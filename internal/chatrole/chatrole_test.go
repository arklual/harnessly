package chatrole

import (
	"strings"
	"testing"
)

// HRN-1528: a planning chat may look but not change; HRN-1530: a coordinator does not edit or run suites.
func TestVerdict(t *testing.T) {
	cases := []struct {
		role    Role
		tool    string
		command string
		refused bool
	}{
		{Plan, "Read", "", false},
		{Plan, "Grep", "", false},
		{Plan, "Edit", "", true},
		{Plan, "Write", "", true},
		{Plan, "apply_patch", "", true},
		{Plan, "Bash", "git log --oneline -5 && grep -rn foo internal | head", false},
		{Plan, "Bash", "sed -n 1,40p a.go 2>/dev/null", false},
		{Plan, "Bash", "sed -i s/a/b/ a.go", true},
		{Plan, "Bash", "echo x > a.go", true},
		{Plan, "Bash", "git checkout -- a.go", true},
		{Plan, "Bash", "rm -rf build", true},
		{Plan, "Bash", "find . -name '*.tmp' -delete", true},
		{Plan, "exec_command", "cat go.mod", false},
		{Plan, "Bash", "sed -n '1,5w out.txt' a.go", true},
		{Plan, "Bash", "cat $(touch x) a", true},
		{Plan, "Bash", "awk '{print > \"f\"}' a", true},
		{Plan, "Bash", "env sh -c 'rm a'", true},
		{Plan, "Bash", "ls | xargs rm", true},
		{Plan, "Bash", "git branch new-one", true},
		{Plan, "mcp__harnessly__submit_plan", "", false},
		{Coordinate, "Edit", "", true},
		{Coordinate, "Bash", "go test ./internal/x", true},
		{Coordinate, "Bash", "cd web && pnpm vitest run a.test.ts", true},
		{Coordinate, "Bash", "git status && git log -3", false},
		{Coordinate, "Read", "", false},
		{None, "Edit", "", false},
	}
	for _, c := range cases {
		if got := Verdict(c.role, c.tool, c.command) != ""; got != c.refused {
			t.Errorf("%s %s %q: refused %v, want %v", c.role, c.tool, c.command, got, c.refused)
		}
	}
}

func TestMarkAndAnswer(t *testing.T) {
	dir := t.TempDir()
	if Of(dir, "hl-abc") != None {
		t.Fatal("no mark is no role")
	}
	if err := Mark(dir, "hl-abc", Plan); err != nil || Of(dir, "hl-abc") != Plan {
		t.Fatalf("mark: %v", err)
	}
	if Mark(dir, "../x", Plan) == nil {
		t.Fatal("a bad session name was taken")
	}
	out := Answer([]byte(`{"tool_name":"Edit","tool_input":{"file_path":"/a"}}`), Plan)
	if !strings.Contains(string(out), `"permissionDecision":"deny"`) || !strings.Contains(string(out), "submit_plan") {
		t.Fatalf("answer: %s", out)
	}
	if look := Answer([]byte(`{"tool_name":"Bash","tool_input":{"command":["bash","-lc","cat a.go"]}}`), Plan); look != nil {
		t.Fatalf("a look of Codex was refused: %s", look)
	}
	if err := Mark(dir, "hl-abc", None); err != nil || Of(dir, "hl-abc") != None {
		t.Fatalf("unmark: %v", err)
	}
}
