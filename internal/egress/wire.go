package egress

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// Wire is the network policy of a deployment as the hub holds and serves it (<hub>/dl/network.json, the file network.json
// in the hub's dist folder): public things only — the names of internal hosts, the company's root certificates, the
// proxy and its exceptions. A client certificate is a secret and stays in the machine's safe (network.clientCert of an app).
type Wire struct {
	InternalHosts []string `json:"internalHosts,omitempty"`
	// CAPem are PEM certificates added to the machines' roots.
	CAPem   string   `json:"caPem,omitempty"`
	Proxy   string   `json:"proxy,omitempty"`
	NoProxy []string `json:"noProxy,omitempty"`
}

// Validate says what is wrong with a policy before it is served or taken.
func (w Wire) Validate() error {
	if w.CAPem != "" {
		if _, err := AddRoots([]byte(w.CAPem)); err != nil {
			return fmt.Errorf("caPem: %w", err)
		}
	}
	if w.Proxy != "" {
		if _, err := ParseProxy(w.Proxy); err != nil {
			return fmt.Errorf("proxy: %w", err)
		}
	}
	for _, h := range w.InternalHosts {
		if strings.ContainsAny(h, "/ \t") || strings.TrimSpace(h) == "" {
			return fmt.Errorf("internalHosts: %q is a host name or *.suffix", h)
		}
	}
	return nil
}

// Policy is the wire policy as a Policy.
func (w Wire) Policy() (Policy, error) {
	if err := w.Validate(); err != nil {
		return Policy{}, err
	}
	p := Policy{Internal: splitList(strings.Join(w.InternalHosts, ",")), NoProxy: splitList(strings.Join(w.NoProxy, ","))}
	if w.CAPem != "" {
		roots, _ := AddRoots([]byte(w.CAPem))
		p.Roots = roots
	}
	if w.Proxy != "" {
		p.Proxy, _ = ParseProxy(w.Proxy)
	}
	return p, nil
}

// Overlay is the hub's policy with the machine's own settings on top: a setting the environment names replaces the
// hub's whole value of it (the list of internal hosts, the roots, the proxy, the exceptions); one it leaves out stays.
func Overlay(hub, env Policy) Policy {
	out := hub
	if len(env.Internal) > 0 {
		out.Internal = env.Internal
	}
	if env.Roots != nil {
		out.Roots = env.Roots
	}
	if env.Proxy != nil {
		out.Proxy = env.Proxy
	}
	if len(env.NoProxy) > 0 {
		out.NoProxy = env.NoProxy
	}
	if env.ClientCert != nil {
		out.ClientCert = env.ClientCert
	}
	return out
}

// CacheFile is where a machine keeps the hub's policy last taken, so that a restart without the hub has it.
const CacheFile = "network-policy.json"

// Fetch reads the hub's policy once. A hub that has none (404) answers the zero wire and no error.
func Fetch(ctx context.Context, hubURL string) (Wire, error) {
	var w Wire
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, strings.TrimRight(hubURL, "/")+"/dl/network.json", nil)
	if err != nil {
		return w, err
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return w, err
	}
	defer res.Body.Close()
	if res.StatusCode == http.StatusNotFound {
		return w, nil
	}
	if res.StatusCode != http.StatusOK {
		return w, fmt.Errorf("hub answered %d", res.StatusCode)
	}
	if err := json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(&w); err != nil {
		return w, err
	}
	return w, w.Validate()
}

// Keep runs the machine's side: it takes the hub's policy now and every hour, sets Overlay(hub, env) as the process's
// policy and writes the hub's part into dir (CacheFile), which it reads first, so the policy is there before the hub
// answers and after a restart without it. It stops with ctx. log is told what went wrong.
func Keep(ctx context.Context, hubURL, dir string, env Policy, log func(msg string, err error)) {
	cache := filepath.Join(dir, CacheFile)
	apply := func(w Wire) {
		hub, err := w.Policy()
		if err != nil {
			log("network policy of the hub is not taken", err)
			return
		}
		Set(Overlay(hub, env))
	}
	if raw, err := os.ReadFile(cache); err == nil {
		var w Wire
		if json.Unmarshal(raw, &w) == nil {
			apply(w)
		}
	}
	if hubURL == "" {
		return
	}
	go func() {
		for {
			w, err := Fetch(ctx, hubURL)
			if err != nil {
				log("network policy of the hub is not read", err)
			} else {
				apply(w)
				if raw, err := json.Marshal(w); err == nil {
					_ = os.MkdirAll(dir, 0o755)
					_ = os.WriteFile(cache, raw, 0o644)
				}
			}
			select {
			case <-ctx.Done():
				return
			case <-time.After(time.Hour):
			}
		}
	}()
}
