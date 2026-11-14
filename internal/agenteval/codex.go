package agenteval

import (
	"bufio"
	"bytes"
	"encoding/json"
	"os"
	"strings"

	"github.com/ly-solutions/harnessly/internal/apps"
)

// ReadCodexRollout reads a Codex session file (~/.codex/sessions/…/rollout-*.jsonl): the function calls with their
// outputs and what the agent said. Tool names are made the scenario's: an MCP tool is "<server>.<tool>", a shell call
// is "Bash" with its command, as a Claude transcript has them, so one scenario judges both agents.
func ReadCodexRollout(path string) (Facts, error) {
	var f Facts
	raw, err := os.ReadFile(path)
	if err != nil {
		return f, err
	}
	idx := map[string]int{}
	sc := bufio.NewScanner(bytes.NewReader(raw))
	sc.Buffer(make([]byte, 0, 1<<20), 64<<20)
	for sc.Scan() {
		var e struct {
			Type    string `json:"type"`
			Payload struct {
				Type      string          `json:"type"`
				Role      string          `json:"role"`
				Name      string          `json:"name"`
				Arguments string          `json:"arguments"`
				Input     string          `json:"input"`
				CallID    string          `json:"call_id"`
				Output    json.RawMessage `json:"output"`
				Content   []struct {
					Type string `json:"type"`
					Text string `json:"text"`
				} `json:"content"`
				Model string `json:"model"`
				Info  *struct {
					Total struct {
						In     int `json:"input_tokens"`
						Cached int `json:"cached_input_tokens"`
						Out    int `json:"output_tokens"`
					} `json:"total_token_usage"`
				} `json:"info"`
			} `json:"payload"`
		}
		if json.Unmarshal(sc.Bytes(), &e) != nil {
			continue
		}
		p := e.Payload
		switch {
		case e.Type == "turn_context" && p.Model != "":
			f.Model = p.Model
		case e.Type == "event_msg" && p.Type == "token_count" && p.Info != nil:
			f.TokensIn = p.Info.Total.In - p.Info.Total.Cached
			f.CacheRead = p.Info.Total.Cached
			f.TokensOut = p.Info.Total.Out
		case e.Type != "response_item":
		case p.Type == "message" && p.Role == "assistant":
			var b strings.Builder
			for _, c := range p.Content {
				b.WriteString(c.Text)
			}
			if t := b.String(); strings.TrimSpace(t) != "" {
				f.Said = append(f.Said, t)
				f.Final = t
			}
		case p.Type == "function_call" || p.Type == "custom_tool_call":
			args := p.Arguments
			if args == "" {
				args = p.Input
			}
			name, a := codexTool(p.Name, args)
			idx[p.CallID] = len(f.Calls)
			f.Calls = append(f.Calls, Call{Name: name, Args: a})
		case p.Type == "function_call_output" || p.Type == "custom_tool_call_output":
			k, ok := idx[p.CallID]
			if !ok {
				continue
			}
			out := resultText(p.Output)
			var wrapped struct {
				Output   string `json:"output"`
				Metadata struct {
					ExitCode *int `json:"exit_code"`
				} `json:"metadata"`
			}
			if json.Unmarshal([]byte(out), &wrapped) == nil && wrapped.Output != "" {
				out = wrapped.Output
				f.Calls[k].Error = wrapped.Metadata.ExitCode != nil && *wrapped.Metadata.ExitCode != 0
			}
			f.Calls[k].Result = clip(out, resultCap)
		}
	}
	return f, sc.Err()
}

// codexTool names a Codex call as a scenario does.
func codexTool(name, args string) (string, json.RawMessage) {
	a := json.RawMessage(args)
	if !json.Valid(a) {
		b, _ := json.Marshal(map[string]string{"input": args})
		a = b
	}
	switch name {
	case "shell", "exec_command", "local_shell", "shell_command":
		var x struct {
			Command any    `json:"command"`
			Cmd     string `json:"cmd"`
		}
		_ = json.Unmarshal(a, &x)
		cmd := x.Cmd
		switch c := x.Command.(type) {
		case string:
			cmd = c
		case []any:
			parts := make([]string, 0, len(c))
			for _, p := range c {
				parts = append(parts, toString(p))
			}
			if len(parts) >= 3 && (parts[0] == "bash" || parts[0] == "sh") && strings.HasPrefix(parts[1], "-") {
				cmd = parts[len(parts)-1]
			} else {
				cmd = strings.Join(parts, " ")
			}
		}
		b, _ := json.Marshal(map[string]string{"command": cmd})
		return "Bash", b
	case "apply_patch":
		return "Edit", a
	}
	if strings.HasPrefix(name, "mcp__") {
		return apps.ToolName(name), a
	}
	if server, tool, ok := strings.Cut(name, "__"); ok && server != "" && tool != "" {
		return server + "." + tool, a
	}
	return name, a
}

func toString(v any) string {
	if s, ok := v.(string); ok {
		return s
	}
	b, _ := json.Marshal(v)
	return string(b)
}
