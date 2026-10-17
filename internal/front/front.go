// Package front is the process on the runtime's port. It answers what the Go runtime already does — slice by slice,
// each switched per machine in state-mode.json — and hands everything else, sockets included, to the old runtime on an
// inner port. Callers (the cluster through the machine agent's tunnels, the agent's relays, the CLIs) see one port.
package front

import (
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"syscall"
	"time"

	"harnessly/internal/agent"
)

// Config is what the front takes from its environment.
type Config struct {
	// Listen is the runtime's port, the one every caller knows.
	Listen string
	// Upstream is the old runtime on its inner port.
	Upstream string
	// DataDir holds state-mode.json, where the machine agent writes which slices are on.
	DataDir string
	Version string
	// CountEvery is how often the paths still handed to the old runtime are logged.
	CountEvery time.Duration
}

// LoadConfig reads the environment.
func LoadConfig() (Config, error) {
	c := Config{
		Listen:     os.Getenv("RUNTIME_FRONT_LISTEN"),
		Upstream:   os.Getenv("RUNTIME_FRONT_UPSTREAM"),
		DataDir:    os.Getenv("AGENT_DATA_DIR"),
		Version:    os.Getenv("AGENT_VERSION"),
		CountEvery: 10 * time.Minute,
	}
	if c.Listen == "" || c.Upstream == "" {
		return c, errors.New("RUNTIME_FRONT_LISTEN and RUNTIME_FRONT_UPSTREAM are required")
	}
	if c.DataDir == "" {
		home, err := os.UserHomeDir()
		if err != nil {
			return c, err
		}
		c.DataDir = filepath.Join(home, ".harnessly")
	}
	if c.Version == "" {
		c.Version = agent.BuildVersion
	}
	return c, nil
}

// Slices says which slices are on, re-reading state-mode.json at most once a second.
type Slices struct {
	file string
	mu   sync.Mutex
	at   time.Time
	on   map[string]bool
}

func NewSlices(dataDir string) *Slices {
	return &Slices{file: filepath.Join(dataDir, "state-mode.json")}
}

func (s *Slices) On(name string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	if time.Since(s.at) > time.Second {
		s.at = time.Now()
		s.on = map[string]bool{}
		var mode struct {
			GoSlices []string `json:"goSlices"`
		}
		if raw, err := os.ReadFile(s.file); err == nil && json.Unmarshal(raw, &mode) == nil {
			for _, n := range mode.GoSlices {
				s.on[n] = true
			}
		}
	}
	return s.on[name]
}

// Route is one thing a slice answers itself. A route without a slice is always the Go runtime's.
type Route struct {
	Slice   string
	Match   func(*http.Request) bool
	Handler http.Handler
}

// Front is the handler on the runtime's port.
type Front struct {
	cfg    Config
	proxy  *httputil.ReverseProxy
	slices *Slices
	routes []Route

	countMu sync.Mutex
	counts  map[string]int
}

func New(cfg Config, routes ...Route) (*Front, error) {
	target, err := url.Parse("http://" + cfg.Upstream)
	if err != nil {
		return nil, err
	}
	f := &Front{cfg: cfg, slices: NewSlices(cfg.DataDir), routes: routes, counts: map[string]int{}}
	f.proxy = &httputil.ReverseProxy{
		Rewrite: func(r *httputil.ProxyRequest) {
			r.SetURL(target)
			// The old runtime tells preview slots and its own pages apart by the host the caller asked for.
			r.Out.Host = r.In.Host
		},
		// Streams (SSE, long downloads) reach the caller as they are written.
		FlushInterval: -1,
		ErrorHandler:  f.upstreamFailed,
	}
	return f, nil
}

// upstreamFailed: an old runtime that is down must look down. A caller that met a refused connection before (the
// cluster deciding a machine is unreachable) now gets its connection dropped, not an answer from a live front.
func (f *Front) upstreamFailed(w http.ResponseWriter, r *http.Request, err error) {
	if errors.Is(err, syscall.ECONNREFUSED) || isDial(err) {
		if hj, ok := w.(http.Hijacker); ok {
			if conn, _, herr := hj.Hijack(); herr == nil {
				_ = conn.Close()
				return
			}
		}
	}
	if r.Context().Err() != nil {
		return // the caller went away
	}
	agent.Log("warn", "old runtime failed a request", agent.F{K: "path", V: r.URL.Path}, agent.F{K: "error", V: err.Error()})
	w.WriteHeader(http.StatusBadGateway)
}

func isDial(err error) bool {
	var op *net.OpError
	return errors.As(err, &op) && op.Op == "dial"
}

func (f *Front) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	for _, route := range f.routes {
		if route.Match(r) && (route.Slice == "" || f.slices.On(route.Slice)) {
			route.Handler.ServeHTTP(w, r)
			return
		}
	}
	f.count(r.URL.Path)
	f.proxy.ServeHTTP(w, r)
}

// pathKey groups paths for the count: the API path without ids.
func pathKey(p string) string {
	p = strings.TrimPrefix(p, "/agents")
	parts := strings.Split(strings.Trim(p, "/"), "/")
	for i, part := range parts {
		if i >= 5 {
			parts = append(parts[:5], "…")
			break
		}
		if len(part) >= 16 || strings.ContainsAny(part, "0123456789") && len(part) > 6 {
			parts[i] = "*"
		}
	}
	return "/" + strings.Join(parts, "/")
}

func (f *Front) count(path string) {
	f.countMu.Lock()
	f.counts[pathKey(path)]++
	f.countMu.Unlock()
}

// LogCounts writes, and resets, how many requests of each path went to the old runtime: the day it stays empty the
// old runtime can go.
func (f *Front) LogCounts() {
	f.countMu.Lock()
	counts := f.counts
	f.counts = map[string]int{}
	f.countMu.Unlock()
	if len(counts) == 0 {
		return
	}
	keys := make([]string, 0, len(counts))
	total := 0
	for k, n := range counts {
		keys = append(keys, k)
		total += n
	}
	sort.Slice(keys, func(i, j int) bool { return counts[keys[i]] > counts[keys[j]] })
	if len(keys) > 40 {
		keys = keys[:40]
	}
	top := make(map[string]int, len(keys))
	for _, k := range keys {
		top[k] = counts[k]
	}
	agent.Log("info", "handed to the old runtime", agent.F{K: "requests", V: total}, agent.F{K: "paths", V: len(counts)}, agent.F{K: "top", V: top})
}
