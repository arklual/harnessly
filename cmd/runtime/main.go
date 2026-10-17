// Command runtime is the per-person runtime on a machine, being moved here a slice at a time. It holds the runtime's
// port: what a slice switched on for this machine covers it answers itself, the rest goes to the previous runtime on
// an inner port.
package main

import (
	"context"
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"harnessly/internal/agent"
	"harnessly/internal/gate"
	"harnessly/internal/machine"
	"harnessly/internal/terminal"
	"harnessly/internal/tmux"
)

func env(name, fallback string) string {
	if v := os.Getenv(name); v != "" {
		return v
	}
	return fallback
}

func fail(err error) {
	agent.Log("error", "runtime failed to start", agent.F{K: "error", V: err.Error()})
	os.Exit(1)
}

// inheritedEnv is the environment a tmux client of a terminal gets: the person's own variables, a known terminal type.
func inheritedEnv() []string {
	keep := map[string]bool{"HOME": true, "USER": true, "LOGNAME": true, "SHELL": true, "PATH": true, "LANG": true, "TMPDIR": true,
		"TMUX_TMPDIR": true, "SSH_AUTH_SOCK": true, "DISPLAY": true, "WAYLAND_DISPLAY": true, "XDG_RUNTIME_DIR": true, "TZ": true}
	out := []string{"TERM=xterm-256color", "COLORTERM=truecolor"}
	for _, kv := range os.Environ() {
		k, _, _ := strings.Cut(kv, "=")
		if keep[k] || strings.HasPrefix(k, "LC_") {
			out = append(out, kv)
		}
	}
	return out
}

type terminalBridge struct {
	old *gate.OldRuntime
	api string
}

func (b terminalBridge) ClaimPrompt(id, session, text string) bool {
	var res struct {
		Claimed bool `json:"claimed"`
	}
	// Unreachable, the old runtime keeps nothing to compare with: the text is typed, as before there was a check.
	if !b.old.Post(b.api+"/terminal/claim", map[string]string{"id": id, "session": session, "text": text}, &res) {
		return true
	}
	return res.Claimed
}

func (b terminalBridge) PromptEnter(session string) {
	go b.old.Post(b.api+"/terminal/enter", map[string]string{"session": session}, nil)
}

func (b terminalBridge) ReconcileCwd(session string) {
	b.old.Post(b.api+"/terminal/reconcile-cwd", map[string]string{"session": session}, nil)
}

func isUpgrade(r *http.Request) bool { return strings.EqualFold(r.Header.Get("Upgrade"), "websocket") }

func pathIs(r *http.Request, p string) bool {
	return r.URL.Path == p || r.URL.Path == "/agents"+p
}

func main() {
	cfg, err := gate.LoadConfig()
	if err != nil {
		fail(err)
	}
	secret, err := agent.Config{SecretFile: os.Getenv("AGENT_SECRET_FILE"), ConfigFile: env("AGENT_CONFIG", cfg.DataDir+"/config.json")}.LoadSecret()
	if err != nil {
		fail(err)
	}
	cookieName := env("RUNTIME_SESSION_COOKIE", "session-token")
	old := &gate.OldRuntime{Upstream: cfg.Upstream, DataDir: cfg.DataDir, TokenHeaders: strings.Split(env("RUNTIME_CLI_TOKEN_HEADERS", "x-cli-token"), ",")}
	tm := tmux.New(tmux.Names{
		Socket:       env("RUNTIME_TMUX_SOCKET", "harnessly"),
		LegacySocket: os.Getenv("RUNTIME_TMUX_LEGACY_SOCKET"),
		Prefix:       env("RUNTIME_SESSION_PREFIX", "hs-"),
		LegacyPrefix: os.Getenv("RUNTIME_LEGACY_SESSION_PREFIX"),
	})
	home, _ := os.UserHomeDir()
	terms := terminal.New(terminal.Config{
		Tmux: tm, Bridge: terminalBridge{old: old, api: env("RUNTIME_OLD_INTERNAL_API", "/api/internal")}, Home: home, Env: inheritedEnv(),
	})

	// A page session: the cookie the cluster gateway (or the machine agent) signs with the pair's secret.
	session := func(next http.HandlerFunc) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			c, err := r.Cookie(cookieName)
			if err != nil || agent.VerifySession(secret, c.Value, time.Now()) != nil {
				w.WriteHeader(http.StatusUnauthorized)
				return
			}
			next(w, r)
		}
	}
	// The old runtime's own calls to what the Go runtime holds.
	internal := func(next http.HandlerFunc) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			if !old.CLITokenOK(r) {
				w.WriteHeader(http.StatusForbidden)
				return
			}
			next(w, r)
		}
	}
	reply := func(w http.ResponseWriter, status int, v any) {
		w.Header().Set("content-type", "application/json")
		w.WriteHeader(status)
		_ = json.NewEncoder(w).Encode(v)
	}
	var body struct {
		Session string `json:"session"`
		Cols    int    `json:"cols"`
		Rows    int    `json:"rows"`
	}
	decode := func(r *http.Request) (string, int, int) {
		b := body
		_ = json.NewDecoder(http.MaxBytesReader(nil, r.Body, 4096)).Decode(&b)
		return b.Session, b.Cols, b.Rows
	}

	routes := []gate.Route{
		{
			Slice: "terminal",
			Match: func(r *http.Request) bool {
				return pathIs(r, "/api/terminal") && isUpgrade(r) && r.URL.Query().Get("session") != ""
			},
			Handler: session(terms.Handle),
		},
		{
			Match: func(r *http.Request) bool { return strings.HasPrefix(r.URL.Path, "/internal/terminal/") },
			Handler: internal(func(w http.ResponseWriter, r *http.Request) {
				switch r.URL.Path {
				case "/internal/terminal/size":
					if cols, rows, ok := terms.Size(r.URL.Query().Get("session")); ok {
						reply(w, 200, map[string]int{"cols": cols, "rows": rows})
						return
					}
					reply(w, 404, map[string]string{"error": "no terminal of this session"})
				case "/internal/terminal/pause":
					s, _, _ := decode(r)
					if cols, rows, ok := terms.Pause(s); ok {
						reply(w, 200, map[string]int{"cols": cols, "rows": rows})
						return
					}
					reply(w, 409, map[string]string{"error": "no terminal of this session, or it is paused"})
				case "/internal/terminal/resume":
					s, _, _ := decode(r)
					terms.Resume(s)
					reply(w, 200, map[string]bool{"ok": true})
				case "/internal/terminal/resize":
					s, cols, rows := decode(r)
					terms.Resize(s, cols, rows)
					reply(w, 200, map[string]bool{"ok": true})
				default:
					w.WriteHeader(http.StatusNotFound)
				}
			}),
		},
	}

	f, err := gate.New(cfg, routes...)
	if err != nil {
		fail(err)
	}
	sessionOK := func(r *http.Request) bool {
		c, err := r.Cookie(cookieName)
		return err == nil && agent.VerifySession(secret, c.Value, time.Now()) == nil
	}
	// The old runtime's API lets in a page session or the runtime's cli-token, and refuses anyone else like this.
	apiRefusal := func(r *http.Request) (int, any, http.Header, bool) {
		if sessionOK(r) || old.CLITokenOK(r) {
			return 0, nil, nil, false
		}
		return http.StatusUnauthorized, map[string]string{"error": "Unauthorized"}, nil, true
	}
	// The read-only answers about this machine and its working trees (slice fsread).
	f.Add(f.AsRoutes(
		gate.JSONRoute{
			Slice: "fsread",
			Match: func(r *http.Request) bool { return pathIs(r, "/api/ticksly/peers") },
			Compute: func(r *http.Request) (int, any, http.Header) {
				if status, v, h, refused := apiRefusal(r); refused {
					return status, v, h
				}
				if !sessionOK(r) { // a cli-token alone is not a person
					return http.StatusForbidden, nil, nil
				}
				return 200, map[string]any{"peers": machine.Peers(home)}, http.Header{"Cache-Control": {"no-store"}}
			},
		},
		gate.JSONRoute{
			Slice: "fsread",
			Match: func(r *http.Request) bool { return pathIs(r, "/api/layout/cwd") },
			Compute: func(r *http.Request) (int, any, http.Header) {
				if status, v, h, refused := apiRefusal(r); refused {
					return status, v, h
				}
				if r.Method != http.MethodGet {
					return 405, map[string]string{"error": "Method not allowed"}, http.Header{"Allow": {"GET"}}
				}
				s := r.URL.Query().Get("session")
				if s == "" {
					return 400, map[string]string{"error": "session parameter required"}, nil
				}
				if !tm.HasSession(s) {
					return 404, map[string]string{"error": "Session not found"}, nil
				}
				cwd, last := machine.SessionCwd(tm, s)
				if cwd == "" {
					return 500, map[string]string{"error": "Failed to get CWD"}, nil
				}
				return 200, map[string]any{"cwd": cwd, "lastCommand": last}, nil
			},
		},
	)...)
	ln, err := net.Listen("tcp", cfg.Listen)
	if err != nil {
		fail(err)
	}
	srv := &http.Server{Handler: f, ReadHeaderTimeout: 10 * time.Second}
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGTERM, syscall.SIGINT)
	defer stop()
	go func() {
		t := time.NewTicker(cfg.CountEvery)
		defer t.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-t.C:
				f.LogCounts()
			}
		}
	}()
	agent.Log("info", "runtime gate listening", agent.F{K: "listen", V: cfg.Listen}, agent.F{K: "upstream", V: cfg.Upstream}, agent.F{K: "version", V: cfg.Version})
	errc := make(chan error, 1)
	go func() { errc <- srv.Serve(ln) }()
	select {
	case err := <-errc:
		if !errors.Is(err, http.ErrServerClosed) {
			fail(err)
		}
	case <-ctx.Done():
		agent.Log("info", "shutting down")
		f.LogCounts()
		terms.Shutdown()
		shutdown, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		_ = srv.Shutdown(shutdown)
	}
}
