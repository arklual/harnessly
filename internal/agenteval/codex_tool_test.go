package agenteval

import "testing"

// Codex's own helper agent counts as a subagent, as Claude's Agent tool does (HRN-1625).
func TestCodexSpawnAgentIsAnAgentCall(t *testing.T) {
	if name, _ := codexTool("spawn_agent", `{"task":"x"}`); name != "Agent" {
		t.Fatalf("spawn_agent → %q", name)
	}
	if name, _ := codexTool("apply_patch", `{}`); name != "Edit" {
		t.Fatalf("apply_patch → %q", name)
	}
}
