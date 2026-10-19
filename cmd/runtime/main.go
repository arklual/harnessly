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
	"path/filepath"
	"strings"
	"sync"
	"syscall"
	"time"

	"harnessly/internal/agent"
	"harnessly/internal/agents/codex"
	"harnessly/internal/gate"
	"harnessly/internal/limits"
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
	old  *gate.OldRuntime
	api  string
	core *coreRef // with the core slice on, the Enter clock and the layouts are this process's
}

// coreRef is set once the core exists (it needs the terminal, which needs this bridge).
type coreRef struct{ c *core }

func (r *coreRef) running() *core {
	if r == nil || r.c == nil || r.c.manager() == nil {
		return nil
	}
	return r.c
}

func (b terminalBridge) ClaimPrompt(id, session, text string) bool {
	if c := b.core.running(); c != nil {
		if svc := c.promptService(); svc != nil {
			return svc.ClaimPrompt(id, session, text)
		}
	}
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
	if c := b.core.running(); c != nil {
		if svc := c.promptService(); svc != nil {
			svc.PromptEnter(session)
			return
		}
	}
	go b.old.Post(b.api+"/terminal/enter", map[string]string{"session": session}, nil)
}

func (b terminalBridge) ReconcileCwd(session string) {
	if c := b.core.running(); c != nil {
		_ = c.store.ReconcileTabCwd(session)
		return
	}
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
	configFile := env("AGENT_CONFIG", cfg.DataDir+"/config.json")
	secret, err := agent.Config{SecretFile: os.Getenv("AGENT_SECRET_FILE"), ConfigFile: configFile}.LoadSecret()
	if err != nil {
		fail(err)
	}
	cookieName := env("RUNTIME_SESSION_COOKIE", "session-token")
	old := &gate.OldRuntime{Upstream: cfg.Upstream, DataDir: cfg.DataDir, TokenHeaders: strings.Split(env("RUNTIME_CLI_TOKEN_HEADERS", "x-cli-token"), ",")}
	home, _ := os.UserHomeDir()
	nice, niceSet := os.LookupEnv("RUNTIME_AGENT_NICE")
	tm := tmux.NewConfig(tmux.Config{
		Names: tmux.Names{
			Socket:       env("RUNTIME_TMUX_SOCKET", "harnessly"),
			LegacySocket: os.Getenv("RUNTIME_TMUX_LEGACY_SOCKET"),
			Prefix:       env("RUNTIME_SESSION_PREFIX", "hs-"),
			LegacyPrefix: os.Getenv("RUNTIME_LEGACY_SESSION_PREFIX"),
		},
		ConfigFile: os.Getenv("RUNTIME_TMUX_CONF"),
		PaneBinDir: os.Getenv("RUNTIME_PANE_BIN_DIR"),
		Nice:       tmux.ParseNiceness(nice, niceSet),
		Home:       home,
	})
	ref := &coreRef{}
	terms := terminal.New(terminal.Config{
		Tmux: tm, Bridge: terminalBridge{old: old, api: env("RUNTIME_OLD_INTERNAL_API", "/api/internal"), core: ref}, Home: home, Env: inheritedEnv(),
	})
	tmuxNames = tm
	hooks := hookConfigFromEnv(configFile)
	pusher := newSharedPusher(cfg.DataDir, hooks)
	ref.c = newCore(coreConfig{DataDir: cfg.DataDir, Home: home, Tmux: tm, Term: terms, Old: old, OldAPI: env("RUNTIME_OLD_INTERNAL_API", "/api/internal"),
		MetaKey: os.Getenv("RUNTIME_TAB_META_KEY"), AgentHeader: os.Getenv("RUNTIME_AGENT_TOKEN_HEADER"),
		CodexbarBin: os.Getenv("RUNTIME_CODEXBAR_BIN"), CodexHome: limits.CodexHome(os.Getenv("CODEX_HOME"), home),
		Prompts: promptConfigFromEnv(cfg.DataDir),
		Hooks:   hooks,
		Push:    pusher,
		Agents: newCoreAgents(coreAgentsConfig{DataDir: cfg.DataDir, Home: home, ConfigFile: configFile,
			ClaudeDir: env("CLAUDE_CONFIG_DIR", filepath.Join(home, ".claude")), CodexDir: env("CODEX_HOME", filepath.Join(home, ".codex")),
			DefaultsKey: env("RUNTIME_LAUNCH_DEFAULTS_KEY", "launchDefaults"), Launcher: os.Getenv("RUNTIME_CLAUDE_LAUNCHER"),
			EditorScript: promptEditorScript(cfg.DataDir), HumanEditorVar: promptHumanEditorVar(),
			Old: old, OldAPI: env("RUNTIME_OLD_INTERNAL_API", "/api/internal"),
			Port: listenPort(cfg.Listen), MCP: codex.MCP{Server: env("RUNTIME_MCP_SERVER", "harnessly"), TokenEnv: os.Getenv("RUNTIME_MCP_TOKEN_ENV")},
			MCPPath: env("RUNTIME_MCP_PATH", "/api/cli/preview/mcp"), ScriptDataDirs: splitList(os.Getenv("RUNTIME_SCRIPT_DATA_DIRS")),
			TokenHeaders: old.TokenHeaders}),
		Launch:   launchConfigFromEnv(home, cfg.DataDir),
		Timeline: timelineConfigFromEnv(cfg.DataDir)})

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
	// With the launch slice on the core starts and resumes agents itself; off, the old runtime still does.
	ref.c.agents.launchOn = func() bool { return f.SliceOn("launch") }
	ref.c.sliceOn = f.SliceOn
	// Like the previous runtime's API, every request a Go route answers re-signs a session past half its age.
	f.RefreshSessions(gate.SessionRefresh{Secret: secret, Cookie: cookieName, MaxAge: sessionMaxAge,
		Skip: openOrToken(cliTokenFirst(cfg.DataDir, old.TokenHeaders))})
	sessionOK := func(r *http.Request) bool {
		c, err := r.Cookie(cookieName)
		return err == nil && agent.VerifySession(secret, c.Value, time.Now()) == nil
	}
	// The old runtime's API lets in a page session or the runtime's cli-token, and refuses anyone else like this.
	apiRefusal := func(r *http.Request) (int, any, http.Header, bool) {
		if sessionOK(r) || old.CLITokenOK(r) {
			return 0, nil, nil, false
		}
		return http.StatusUnauthorized, map[string]string{"error": "Unauthorized"}, http.Header{"Content-Type": {"application/json"}}, true
	}
	d := deps{
		Home:          home,
		DataDir:       cfg.DataDir,
		ConfigFile:    configFile,
		WorkspaceRoot: env("RUNTIME_WORKSPACE_DIR", home),
		Tmux:          tm,
		TokenHeaders:  old.TokenHeaders,
		Old:           old,
		SessionOK:     sessionOK,
		APIRefusal:    apiRefusal,
		Claims: func(r *http.Request) map[string]any {
			c, err := r.Cookie(cookieName)
			if err != nil {
				return nil
			}
			claims, _ := agent.VerifiedPayload(secret, c.Value, time.Now())
			return claims
		},
	}
	f.Add(ref.c.routes(func(r *http.Request) bool { return sessionOK(r) || old.CLITokenOK(r) }, old.CLITokenOK)...)
	f.Add(ref.c.promptRoutes(sessionOK, apiRefusal)...)
	f.Add(ref.c.launchRoutes(f, d, machineAgent(secret, cookieName))...)
	f.Add(ref.c.layoutRoutes(f, d)...)
	f.Add(ref.c.checkpointRoutes(f, d)...)
	f.Add(ref.c.hookRoutes(cliTokenFirst(cfg.DataDir, old.TokenHeaders), apiRefusal)...)
	f.Add(ref.c.timelineSocketRoutes(sessionOK)...)
	f.Add(ref.c.timelineRoutes(f, d)...)
	f.Add(ref.c.designRoutes(f, d, pusher)...)
	startDesign(f, d)
	// The timeline's sockets close when its slice switches off; the cluster's proxy opens them again, on the old runtime.
	f.OnSliceChange("timeline", func(on bool) {
		if !on {
			ref.c.timeline.Shutdown()
		}
	})
	// The core runs while its slice is on; its shadow runs while only "core-shadow" is, and gives way to the core.
	var shadowMu sync.Mutex
	var shadow *coreShadow
	currentShadow := func() *coreShadow {
		shadowMu.Lock()
		defer shadowMu.Unlock()
		return shadow
	}
	settleCore := func() {
		shadowMu.Lock()
		defer shadowMu.Unlock()
		coreOn, shadowOn := f.SliceOn("core"), f.SliceOn("core-shadow")
		if coreOn || !shadowOn {
			if shadow != nil {
				shadow.stop()
				shadow = nil
			}
		}
		if coreOn {
			go func() {
				ref.c.start()
				// The timeline was switched on before the core it needs: the old runtime's sockets move here now.
				if f.SliceOn("timeline") {
					f.CloseProxied("timeline")
				}
			}()
		} else {
			ref.c.stop()
			if shadowOn && shadow == nil {
				shadow = ref.c.startShadow(secret, cookieName, cfg.Upstream)
			}
		}
	}
	f.Add(ref.c.shadowTees(f, currentShadow)...)
	ref.c.resumeAtStart.Store(f.SliceOn("core"))
	f.OnSliceChange("core", func(bool) { settleCore() })
	f.OnSliceChange("core-shadow", func(bool) { settleCore() })
	settleCore()
	f.Add(f.AsRoutes(machineSliceRoutes(d, cfg.Listen, cfg.Upstream, pusher, hooks)...)...)
	f.Add(voiceRoutes(d)...)
	for _, group := range routeGroups {
		f.Add(f.AsRoutes(group(d)...)...)
	}
	for _, group := range bodyRouteGroups {
		f.Add(f.AsBodyRoutes(group(d)...)...)
	}
	ln, err := net.Listen("tcp", cfg.Listen)
	if err != nil {
		fail(err)
	}
	// The machine agent's status and sync relays move to the core slice whole: sockets the old runtime holds are closed
	// when it switches on, and the agent dials again.
	f.HandOverSockets("core", "/api/status", "/api/sync")
	f.HandOverSockets("timeline", "/api/timeline")
	f.HandOverSockets("voice", "/api/voice")
	srv := &http.Server{Handler: f, ReadHeaderTimeout: 10 * time.Second, ConnContext: gate.ConnContext}
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGTERM, syscall.SIGINT)
	defer stop()
	go f.WatchSlices(ctx)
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
