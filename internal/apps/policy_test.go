package apps

import "testing"

func TestDecide(t *testing.T) {
	cashback := &Manifest{ID: "acme.cashback", Agent: &Agent{Tools: &ToolPolicy{
		Allow:   []string{"bank-cashback.*", "app.*", "Read"},
		Deny:    []string{"Bash", "WebFetch", "mcp:*"},
		Confirm: []string{"bank-cashback.create"},
	}}}
	review := &Manifest{ID: "ticksly.mr-review", Agent: &Agent{Tools: &ToolPolicy{
		Deny: []string{"Edit", "Write", "Bash(git push*)"},
	}}}
	bash := func(cmd string) Call { return Call{Tool: "Bash", Input: map[string]any{"command": cmd}} }

	cases := []struct {
		name string
		apps []*Manifest
		call Call
		want Decision
		app  string
	}{
		{"own server allowed over mcp:*", []*Manifest{cashback}, Call{Tool: "mcp__plugin_acme-cashback_bank-cashback__list"}, DecideAllow, "acme.cashback"},
		{"own server by bare name", []*Manifest{cashback}, Call{Tool: "mcp__bank-cashback__list"}, DecideAllow, "acme.cashback"},
		{"exact confirm beats the mask", []*Manifest{cashback}, Call{Tool: "mcp__plugin_acme-cashback_bank-cashback__create"}, DecideConfirm, "acme.cashback"},
		{"other MCP denied", []*Manifest{cashback}, Call{Tool: "mcp__github__create_issue"}, DecideDeny, "acme.cashback"},
		{"host tools", []*Manifest{cashback}, Call{Tool: "mcp__harnessly-app__flow_go"}, DecideAllow, "acme.cashback"},
		{"built-in denied", []*Manifest{cashback}, bash("ls"), DecideDeny, "acme.cashback"},
		{"built-in allowed", []*Manifest{cashback}, Call{Tool: "Read"}, DecideAllow, "acme.cashback"},
		{"no rule", []*Manifest{review}, Call{Tool: "Read"}, DecideNone, ""},
		{"bash rule matches", []*Manifest{review}, bash("git push origin main"), DecideDeny, "ticksly.mr-review"},
		{"bash rule misses", []*Manifest{review}, bash("git status"), DecideNone, ""},
		{"claude's colon form", []*Manifest{{ID: "x.y", Agent: &Agent{Tools: &ToolPolicy{Deny: []string{"Bash(rm:*)"}}}}}, bash("rm -rf /"), DecideDeny, "x.y"},
		{"allow of one app", []*Manifest{cashback, review}, Call{Tool: "Read"}, DecideAllow, "acme.cashback"},
		{"deny of the other app", []*Manifest{cashback, review}, Call{Tool: "Edit"}, DecideDeny, "ticksly.mr-review"},
		{"no apps", nil, bash("ls"), DecideNone, ""},
	}
	for _, c := range cases {
		got := Decide(c.apps, c.call)
		if got.Decision != c.want || got.App != c.app {
			t.Errorf("%s: got %+v", c.name, got)
		}
	}
}

func TestGlob(t *testing.T) {
	for _, c := range []struct {
		p, s string
		want bool
	}{
		{"git push*", "git push --force", true},
		{"git push*", "git pull", false},
		{"*secret*", "cat my-secret.txt", true},
		{"a*b*c", "a-x-b-y-c", true},
		{"a*b*c", "a-x-c", false},
		{"exact", "exact", true},
	} {
		if got := glob(c.p, c.s); got != c.want {
			t.Errorf("glob(%q, %q) = %v", c.p, c.s, got)
		}
	}
}
