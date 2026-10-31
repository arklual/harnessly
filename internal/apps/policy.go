package apps

import (
	"strings"
)

// The tool policy of the apps on in a chat: what the app-guard hook answers for each tool call the agent makes.
//
// A rule names a tool as the manifest writes it: a built-in tool (Bash, Edit), a built-in tool with a rule on its input
// (Bash(git push*)), a tool of an MCP server (bank-cashback.create, bank-cashback.*), the host's app.* tools or mcp:*
// for every MCP tool. Within one app the most specific rule that matches wins, so "deny mcp:*" with "allow
// bank-cashback.*" shuts out every MCP server but the bank's; on a tie deny beats confirm and confirm beats allow.
// Across the apps of a chat a deny of any app wins, then a confirm of any, then an allow. A call no rule names is left
// to the chat's own permissions.

// Decision is the guard's answer for one call.
type Decision string

const (
	// DecideNone: no app has a rule for the call; the chat's own permissions decide.
	DecideNone    Decision = ""
	DecideAllow   Decision = "allow"
	DecideConfirm Decision = "confirm"
	DecideDeny    Decision = "deny"
)

func (d Decision) rank() int {
	switch d {
	case DecideDeny:
		return 3
	case DecideConfirm:
		return 2
	case DecideAllow:
		return 1
	}
	return 0
}

// Call is one tool call as the agent's hook reports it.
type Call struct {
	// Tool is the agent's own name of the tool: Bash, Edit, mcp__bank-cashback__create,
	// mcp__plugin_acme-cashback_bank-cashback__create.
	Tool string
	// Input is the call's arguments: for Bash, command; for the file tools, file_path.
	Input map[string]any
}

// Verdict is the decision with the app and the rule that made it, for the reason the agent reads.
type Verdict struct {
	Decision Decision
	App      string
	Rule     string
}

// Reason is the verdict in words for the agent.
func (v Verdict) Reason(appName string) string {
	switch v.Decision {
	case DecideDeny:
		return "The app " + appName + " turned on in this chat does not allow this tool (" + v.Rule + "). Do it another way, within the app's tools, or ask the person to turn the app off."
	case DecideConfirm:
		return "The app " + appName + " asks the person to confirm this call (" + v.Rule + ")."
	}
	return ""
}

// Decide is the verdict of the apps on in a chat for one call.
func Decide(apps []*Manifest, call Call) Verdict {
	best := Verdict{}
	for _, m := range apps {
		if m == nil || m.Agent == nil || m.Agent.Tools == nil {
			continue
		}
		d, rule := decideOne(m.Agent.Tools, call)
		if d.rank() > best.Decision.rank() {
			best = Verdict{Decision: d, App: m.ID, Rule: rule}
		}
	}
	return best
}

// decideOne is one app's decision: the most specific matching rule.
func decideOne(t *ToolPolicy, call Call) (Decision, string) {
	bestScore, bestDecision, bestRule := -1, DecideNone, ""
	try := func(rules []string, d Decision) {
		for _, rule := range rules {
			score := match(rule, call)
			if score < 0 {
				continue
			}
			if score > bestScore || (score == bestScore && d.rank() > bestDecision.rank()) {
				bestScore, bestDecision, bestRule = score, d, rule
			}
		}
	}
	try(t.Deny, DecideDeny)
	try(t.Confirm, DecideConfirm)
	try(t.Allow, DecideAllow)
	return bestDecision, bestRule
}

// match says how specifically a rule names the call: -1 when it does not, otherwise a score that grows with the
// literal part of the rule (an exact name beats a mask, a mask with a longer prefix beats a shorter one, mcp:* and *
// are the least specific).
func match(rule string, call Call) int {
	switch rule {
	case "*":
		return 0
	case "mcp:*":
		if strings.HasPrefix(call.Tool, "mcp__") {
			return 1
		}
		return -1
	}
	if name, arg, ok := strings.Cut(rule, "("); ok && strings.HasSuffix(arg, ")") {
		if name != call.Tool {
			return -1
		}
		pattern := strings.TrimSuffix(arg, ")")
		value := ruleInput(call)
		if !glob(pattern, value) {
			return -1
		}
		return 1000 + len(strings.TrimRight(pattern, "*"))
	}
	server, tool, isMCP := mcpParts(call.Tool)
	var name string
	if isMCP {
		name = server + "." + tool
		if server == hostServer {
			name = "app." + tool
		}
	} else {
		name = call.Tool
	}
	if !strings.HasSuffix(rule, "*") {
		if rule == name {
			return 500 + len(rule)
		}
		return -1
	}
	prefix := strings.TrimSuffix(rule, "*")
	if strings.HasPrefix(name, prefix) {
		return 10 + len(prefix)
	}
	return -1
}

// hostServer is the MCP server of the host's app.* tools.
const hostServer = "harnessly-app"

// mcpParts reads an MCP tool name: mcp__<server>__<tool>, where a plugin's server is plugin_<plugin>_<server>.
func mcpParts(tool string) (server, name string, ok bool) {
	rest, ok := strings.CutPrefix(tool, "mcp__")
	if !ok {
		return "", "", false
	}
	server, name, ok = strings.Cut(rest, "__")
	if !ok {
		return "", "", false
	}
	if p, ok := strings.CutPrefix(server, "plugin_"); ok {
		// plugin_<plugin>_<server>: a plugin name is the app's id with '.' as '-', which has no '_'.
		if _, s, found := strings.Cut(p, "_"); found {
			server = s
		}
	}
	return server, name, true
}

// ruleInput is what a rule in parentheses is matched against: Bash's command, a file tool's path, a fetch's address.
func ruleInput(call Call) string {
	for _, key := range []string{"command", "file_path", "notebook_path", "path", "url", "pattern"} {
		if v, ok := call.Input[key].(string); ok {
			return strings.TrimSpace(v)
		}
	}
	return ""
}

// glob matches s against a pattern where * stands for any run of characters; Claude's own "git push:*" is "git push*".
func glob(pattern, s string) bool {
	pattern = strings.ReplaceAll(pattern, ":*", "*")
	parts := strings.Split(pattern, "*")
	if len(parts) == 1 {
		return s == pattern
	}
	if !strings.HasPrefix(s, parts[0]) {
		return false
	}
	s = s[len(parts[0]):]
	for i := 1; i < len(parts)-1; i++ {
		j := strings.Index(s, parts[i])
		if j < 0 {
			return false
		}
		s = s[j+len(parts[i]):]
	}
	return strings.HasSuffix(s, parts[len(parts)-1])
}
