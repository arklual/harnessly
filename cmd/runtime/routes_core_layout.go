package main

import (
	"crypto/subtle"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"

	"harnessly/internal/agent"
	"harnessly/internal/coreapi/layoutapi"
	"harnessly/internal/gate"
	"harnessly/internal/jsvalue"
	"harnessly/internal/paneintents"
	"harnessly/internal/panel"
	"harnessly/internal/state"
	"harnessly/internal/vault"
)

// The core slice's routes over layouts, workspaces, the CLIs' tabs and the pane's bridges. What they need from parts
// not yet in Go comes through these hooks; until the sync socket is wired the routes stay with the previous runtime.
var (
	coreStatus layoutapi.Status
	coreAgents layoutapi.Agents
	coreSync   layoutapi.Sync
	// coreStore is the one store of the data directory, for the status keeper when it moves here.
	coreStore *state.Store
)

func init() { gateRouteGroups = append(gateRouteGroups, coreLayoutRoutes) }

// cliTokenFirst checks the cli-token the way the previous runtime's handlers did: the first token header present
// decides, whatever the others carry.
func cliTokenFirst(dataDir string, headers []string) func(*http.Request) bool {
	return func(r *http.Request) bool {
		raw, _ := os.ReadFile(filepath.Join(dataDir, "cli-token"))
		token := strings.TrimSpace(string(raw))
		for _, h := range headers {
			vs, present := r.Header[http.CanonicalHeaderKey(strings.TrimSpace(h))]
			if !present {
				continue
			}
			return token != "" && len(vs) > 0 && subtle.ConstantTimeCompare([]byte(vs[0]), []byte(token)) == 1
		}
		return false
	}
}

func panelTargets() panel.Targets {
	t := panel.Targets{
		StandDomain:  os.Getenv("RUNTIME_STAND_DOMAIN"),
		PortalHost:   os.Getenv("RUNTIME_DOCS_HOST"),
		ReaderHost:   os.Getenv("RUNTIME_PLATFORM_HOST"),
		ReaderPath:   env("RUNTIME_DOCS_READER_PATH", "/agents/docs/"),
		GitLabHosts:  splitList(os.Getenv("RUNTIME_GITLAB_HOSTS")),
		TaskExamples: os.Getenv("RUNTIME_TASK_EXAMPLES"),
	}
	if re := os.Getenv("RUNTIME_TASK_KEY_RE"); re != "" {
		if compiled, err := regexp.Compile(re); err == nil {
			t.TaskKey = compiled
		} else {
			agent.Log("warn", "RUNTIME_TASK_KEY_RE does not compile", agent.F{K: "error", V: err.Error()})
		}
	}
	return t
}

func coreLayoutRoutes(d deps, f *gate.Gate) []gate.Route {
	coreStore = state.New(state.Config{
		DataDir:          d.DataDir,
		Tmux:             state.FromTmux(d.Tmux),
		AgentTokenHeader: env("AGENT_LOCAL_TOKEN_HEADER", "x-agent-local-token"),
		MetaKey:          env("RUNTIME_TAB_META_KEY", "meta"),
		Home:             d.Home,
	})
	if coreSync == nil {
		return nil
	}
	publish := func(event *jsvalue.Object) { coreSync.Broadcast(event) }
	deps := &layoutapi.Deps{
		Store:       coreStore,
		Tmux:        layoutapi.FromTmux(d.Tmux),
		Status:      coreStatus,
		Agents:      coreAgents,
		Sync:        coreSync,
		Intents:     paneintents.New(filepath.Join(d.DataDir, "pane-intents.json"), nil, true),
		Panel:       panel.NewBridge(publish, coreSync.ClientCount),
		Vault:       vault.NewBridge(publish, coreSync.ClientCount),
		Targets:     panelTargets(),
		Session:     d.SessionOK,
		CLIToken:    cliTokenFirst(d.DataDir, d.TokenHeaders),
		PlatformAPI: platformAPI,
		Home:        d.Home,
	}
	main, shadow := layoutapi.Routes(deps)
	routes := []gate.Route{{Slice: "core", Match: main.Match, Handler: main.Handler}}
	return append(routes, f.AsBodyRoutes(gate.BodyRoute{Slice: "core", Match: shadow.Match, Serve: shadow.Handler.ServeHTTP})...)
}
