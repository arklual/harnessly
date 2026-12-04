package claude

import (
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

// A read-only chat (HRN-1915) starts in the CLI's restricted mode with reading tools only: no MCP server, no plugin,
// no skipped permissions, the write and send commands denied, and so does its resume.
func TestReadOnlyLaunchFlags(t *testing.T) {
	c := testConfig(t)
	c.HooksPath = filepath.Join(t.TempDir(), "hooks.json")
	if err := os.WriteFile(c.HooksPath, []byte(`{"hooks":{}}`), 0o600); err != nil {
		t.Fatal(err)
	}
	c.PluginDir = func() string { return "/data/skills" }
	l := launch("opus", "")
	l.ReadOnly = true
	got, err := c.Flags("work", l, nil)
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{"--restricted", "--strict-mcp-config", "--tools 'Read,Grep,Glob,Bash'", "--permission-mode dontAsk", "--model 'opus'"} {
		if !strings.Contains(got, want) {
			t.Fatalf("no %s in %q", want, got)
		}
	}
	for _, never := range []string{"--mcp-config", "--plugin-dir", "--dangerously-skip-permissions", "bypassPermissions"} {
		if strings.Contains(got, never) {
			t.Fatalf("%s in %q", never, got)
		}
	}
	f := strings.Fields(got)
	i := slices.Index(f, "--settings")
	if i < 0 {
		t.Fatalf("no settings: %q", got)
	}
	raw, err := os.ReadFile(strings.Trim(f[i+1], "'"))
	if err != nil {
		t.Fatal(err)
	}
	var s struct {
		Permissions struct{ Allow, Deny []string } `json:"permissions"`
	}
	_ = json.Unmarshal(raw, &s)
	for _, d := range []string{"Edit", "Write", "WebFetch", "Bash(harnessly issue comment:*)"} {
		if !slices.Contains(s.Permissions.Deny, d) {
			t.Fatalf("%s not denied: %v", d, s.Permissions.Deny)
		}
	}
	if slices.Contains(s.Permissions.Allow, "Bash") || !slices.Contains(s.Permissions.Allow, "Bash(git log:*)") {
		t.Fatalf("allow %v", s.Permissions.Allow)
	}
	resume, err := c.ResumeCommand(session, "work", l)
	if err != nil || !strings.Contains(resume, "--restricted") || strings.Contains(resume, "--mcp-config") {
		t.Fatalf("resume: %q %v", resume, err)
	}
}
