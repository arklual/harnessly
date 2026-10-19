package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"time"

	"harnessly/internal/agent"
	"harnessly/internal/agents"
	"harnessly/internal/agents/claude"
	"harnessly/internal/agents/codex"
	"harnessly/internal/catalog"
	"harnessly/internal/coreapi/layoutapi"
	"harnessly/internal/gate"
	"harnessly/internal/jsvalue"
	"harnessly/internal/nodejson"
	"harnessly/internal/preflight"
)

// coreAgents is what the core's routes need of the agent CLIs: whether they can run, the lines that start and resume
// them, and starting a conversation the platform's way, which the old runtime still does (slice 8).
type coreAgents struct {
	checker *preflight.Checker
	options catalog.LaunchConfig
	claude  claude.LaunchConfig
	// codexLauncher is the Codex launcher script; the old runtime writes it, the line only names it.
	codexLauncher string
	old           *gate.OldRuntime
	oldAPI        string
	client        *http.Client
}

type coreAgentsConfig struct {
	DataDir, Home, ConfigFile string
	ClaudeDir, CodexDir       string
	DefaultsKey               string
	// Launcher is the managed Claude launcher ("" runs `claude`).
	Launcher string
	// EditorScript is the prompt editor script Claude gets as its editor (the prompt service's RUNTIME_PROMPT_EDITOR),
	// HumanEditorVar the variable it finds the person's editor in.
	EditorScript, HumanEditorVar string
	Old                          *gate.OldRuntime
	OldAPI                       string
}

// skipPermissions: the runtime config's dangerouslySkipPermissions, read at every launch as the old runtime did.
func skipPermissions(configFile string) func() bool {
	return func() bool {
		raw, err := os.ReadFile(configFile)
		if err != nil {
			return false
		}
		v, err := jsvalue.Parse(raw)
		o, _ := v.(*jsvalue.Object)
		if err != nil || o == nil {
			return false
		}
		skip, _ := o.Get("dangerouslySkipPermissions")
		return jsvalue.Truthy(skip)
	}
}

func newCoreAgents(c coreAgentsConfig) *coreAgents {
	editor := func() (string, error) {
		script := c.EditorScript
		if script == "" {
			return "", errors.New("no prompt editor configured")
		}
		if _, err := os.Stat(script); err != nil {
			return "", err
		}
		return script, nil
	}
	return &coreAgents{
		checker: preflight.New(c.Home),
		options: catalog.LaunchConfig{ClaudeDir: c.ClaudeDir, CodexDir: c.CodexDir, RuntimeConfig: c.ConfigFile, DefaultsKey: c.DefaultsKey},
		claude: claude.LaunchConfig{
			HooksPath:       filepath.Join(c.DataDir, "hooks.json"),
			MCPConfigPath:   filepath.Join(c.DataDir, "preview-mcp.json"),
			WorkspacePrompt: func(ws string) string { return filepath.Join(c.DataDir, "workspaces", ws, "claude-prompt.md") },
			JoinDir:         filepath.Join(c.DataDir, "launch-prompts"),
			Launcher:        c.Launcher,
			SkipPermissions: skipPermissions(c.ConfigFile),
			EditorScript:    editor,
			HumanEditorVar:  c.HumanEditorVar,
		},
		codexLauncher: filepath.Join(c.DataDir, "codex-launcher.js"),
		old:           c.Old,
		oldAPI:        c.OldAPI,
		client:        &http.Client{Timeout: 60 * time.Second},
	}
}

// Availability is the previous runtime's agent-availability over the preflight's answer.
func (a *coreAgents) Availability(panelType string) *layoutapi.Unavailable {
	if agents.ProviderOfPanel(panelType) == "" {
		return nil
	}
	return availability(a.checker.Runtime(), panelType)
}

func availability(r preflight.Result, panelType string) *layoutapi.Unavailable {
	switch agents.ProviderOfPanel(panelType) {
	case agents.Claude:
		if r.Claude.Installed {
			return nil
		}
		if r.Claude.BinaryPath != nil {
			return &layoutapi.Unavailable{Code: "agent-path-missing", ProviderID: agents.Claude, ProviderDisplayName: "Claude Code",
				PanelType: agents.ClaudePanel, SuggestedCommand: "claude-path"}
		}
		return &layoutapi.Unavailable{Code: "agent-not-installed", ProviderID: agents.Claude, ProviderDisplayName: "Claude Code",
			PanelType: agents.ClaudePanel, SuggestedCommand: "claude"}
	case agents.Codex:
		if r.Codex.Installed {
			return nil
		}
		return &layoutapi.Unavailable{Code: "agent-not-installed", ProviderID: agents.Codex, ProviderDisplayName: "Codex",
			PanelType: agents.CodexPanel}
	}
	return nil
}

var (
	claudeEfforts = []string{"low", "medium", "high", "xhigh", "max", "ultracode"}
	effortLabels  = map[string]string{"none": "Без рассуждения", "minimal": "Minimal", "low": "Low", "medium": "Medium", "high": "High",
		"xhigh": "Extra high", "max": "Max", "ultra": "Ultra", "ultracode": "Ultracode"}
	providerTitles = map[string]string{agents.Claude: "Claude", agents.Codex: "Codex"}
)

func effortLabel(e string) string {
	if l, ok := effortLabels[e]; ok {
		return l
	}
	return e
}

func findModel(models []catalog.Model, id string) *catalog.Model {
	for i := range models {
		if models[i].ID == id {
			return &models[i]
		}
	}
	return nil
}

// effortsFor: the levels offered for a model; for «Авто», those of the CLI's default model, else Claude's own list.
func effortsFor(provider string, o catalog.LaunchOptions, model *string) []string {
	if model != nil {
		if m := findModel(o.Models, *model); m != nil {
			return m.Efforts
		}
		return nil
	}
	if o.CliDefault.Model != nil {
		if m := findModel(o.Models, *o.CliDefault.Model); m != nil {
			return m.Efforts
		}
	}
	if provider == agents.Claude {
		return claudeEfforts
	}
	return nil
}

// ValidateLaunch is validateLaunchChoice: the shape first, then this machine's catalog.
func (a *coreAgents) ValidateLaunch(provider string, model, effort any) (*agents.Launch, string) {
	if model == nil && effort == nil {
		return nil, ""
	}
	l := &agents.Launch{}
	if model != nil {
		s, ok := model.(string)
		if !ok || !agents.ModelIDRe.MatchString(s) {
			return nil, "Недопустимое имя модели"
		}
		l.Model = &s
	}
	if effort != nil {
		s, ok := effort.(string)
		known := ok && agents.IsKnownEffort(s)
		if provider == agents.Claude {
			known = ok && slices.Contains(claudeEfforts, s)
		}
		if !known {
			return nil, "Недопустимая глубина рассуждения"
		}
		l.Effort = &s
	}
	o := a.options.Launch(provider)
	if l.Model != nil && findModel(o.Models, *l.Model) == nil {
		return nil, "Модель «" + *l.Model + "» недоступна для " + providerTitles[provider] + " на этой машине"
	}
	if l.Effort != nil && !slices.Contains(effortsFor(provider, o, l.Model), *l.Effort) {
		who := "по умолчанию"
		if l.Model != nil {
			who = *l.Model
		} else if o.CliDefault.Model != nil {
			who = *o.CliDefault.Model
		}
		return nil, "Модель " + who + " не поддерживает глубину «" + effortLabel(*l.Effort) + "»"
	}
	return l, ""
}

func (a *coreAgents) codexLine(workspaceID, resumeID string, launch *agents.Launch) (string, error) {
	content, err := os.ReadFile(a.codexLauncher)
	if err != nil {
		return "", errors.New("the Codex launcher is not written yet")
	}
	return codex.LaunchConfig{LauncherScript: a.codexLauncher, LauncherContent: content}.LauncherLine(workspaceID, resumeID, launch)
}

// LaunchLine is the line that starts a new conversation.
func (a *coreAgents) LaunchLine(provider, workspaceID string, launch *agents.Launch) (string, error) {
	if provider == agents.Codex {
		return a.codexLine(workspaceID, "", launch)
	}
	return a.claude.LaunchCommand(workspaceID, launch, nil)
}

// ResumeLine is the line that resumes a conversation.
func (a *coreAgents) ResumeLine(provider, sessionID, workspaceID string, launch *agents.Launch) (string, error) {
	if provider == agents.Codex {
		return a.codexLine(workspaceID, sessionID, launch)
	}
	return a.claude.ResumeCommand(sessionID, workspaceID, launch)
}

func (a *coreAgents) post(path string, body any) (int, []byte, error) {
	if a.old == nil {
		return 0, nil, errors.New("no old runtime")
	}
	ctx, cancel := context.WithTimeout(context.Background(), a.client.Timeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, "http://"+a.old.Upstream+a.oldAPI+path, bytes.NewReader(nodejson.Marshal(body)))
	if err != nil {
		return 0, nil, err
	}
	req.Header.Set("content-type", "application/json")
	raw, _ := os.ReadFile(filepath.Join(a.old.DataDir, "cli-token"))
	for _, h := range a.old.TokenHeaders {
		req.Header.Set(h, string(bytes.TrimSpace(raw)))
	}
	res, err := a.client.Do(req)
	if err != nil {
		return 0, nil, err
	}
	defer res.Body.Close()
	out, _ := io.ReadAll(io.LimitReader(res.Body, 4<<20))
	return res.StatusCode, out, nil
}

// Start has the old runtime start a conversation (its agent start is slice 8) and answers what it did.
func (a *coreAgents) Start(r layoutapi.StartRequest) layoutapi.StartResult {
	body := map[string]any{"provider": r.Provider, "workspaceId": r.WorkspaceID, "prompt": r.Prompt, "tabName": r.TabName, "launch": nil}
	if r.Launch != nil {
		body["launch"] = r.Launch
	}
	status, raw, err := a.post("/core/agent-start", body)
	var answer struct {
		OK           bool `json:"ok"`
		Status       int  `json:"status"`
		Body         json.RawMessage
		Conversation struct {
			ID string `json:"id"`
		} `json:"conversation"`
	}
	if err != nil || status != http.StatusOK || json.Unmarshal(raw, &answer) != nil {
		agent.Log("warn", "core: the old runtime did not start the agent", agent.F{K: "status", V: status})
		return layoutapi.StartResult{Status: http.StatusBadGateway, Body: []byte(`{"error":"Не удалось запустить агента: старый рантайм не ответил"}`)}
	}
	if answer.OK && answer.Conversation.ID != "" {
		return layoutapi.StartResult{ConversationID: answer.Conversation.ID}
	}
	if answer.Status == 0 || len(answer.Body) == 0 {
		return layoutapi.StartResult{Status: http.StatusInternalServerError, Body: []byte(`{"error":"Не удалось запустить агента"}`)}
	}
	return layoutapi.StartResult{Status: answer.Status, Body: answer.Body}
}

// AutoResume has the old runtime resume the agents that ran before a restart. On a release the gate is up before the
// old runtime has started, so the call is repeated until that runtime answers.
func (a *coreAgents) AutoResume() {
	go func() {
		status := 0
		for deadline := time.Now().Add(autoResumeWait); ; time.Sleep(autoResumeRetry) {
			var err error
			status, _, err = a.post("/core/auto-resume", map[string]any{})
			if err == nil && status/100 == 2 {
				return
			}
			starting := err != nil || status == http.StatusNotFound || status/100 == 5
			if !starting || time.Now().After(deadline) {
				break
			}
		}
		agent.Log("warn", "core: the old runtime did not resume the agents", agent.F{K: "status", V: status})
	}()
}

var (
	autoResumeWait  = 3 * time.Minute
	autoResumeRetry = 3 * time.Second
)
