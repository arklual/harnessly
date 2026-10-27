package typist

import (
	"errors"
	"testing"
)

// The command of the screen of TCK-3205 as the hook summarised it.
const wrappedSummary = "$ cd /tmp/claude-995/-var-lib-ticksly-ai-profiles-sergey-projects/2f3c3409-3642-4b42-a945-ff3388519f95/scratchpad && rm -f food/* && sed -i \"s/^Q=.*/Q={'tapas':'tapas bar Barcelona counter','vermut':'vermut Barcelona','paella':'paella Barceloneta','xocolata':'xocolata amb melindros','bomba':'bomba Barceloneta tapa','pintxos':'pintxos Barcelona','cova':'La Cova Fumada'}/\" food_fetch.py && timeout 200 python3 -I food_fetch.py"

// Claude 2.1.311 draws a Bash command in a box with a gutter («│ » on every wrapped line), wraps it anywhere, leaves
// out a «cd <dir> &&» that goes nowhere, and puts a warning and the auto-deny timer between the command and the
// question (TCK-3205): the menu is still the one decided on.
func TestPickOnTheBoxOfClaude2_1_311(t *testing.T) {
	const real = "claude-2.1.311-bash-box-gutter.ansi.txt"
	cases := []struct {
		name, screen, command string
		keys                  bool
	}{
		{"a long command wrapped in the gutter, a warning and a timer above the question",
			"claude-2.1.311-bash-dangerous-rm-auto-deny.ansi.txt", wrappedSummary, true},
		{"the same screen, the command without its cd", "claude-2.1.311-bash-dangerous-rm-auto-deny.ansi.txt",
			"$ rm -f food/* && sed -i \"s/^Q=.*/Q={'tapas':'tapas bar Barcelona counter'", true},
		{"a real capture: the cd left out by Claude", real,
			"$ cd /tmp/claude-995/-var-lib-ticksly-ai-profiles-sergey-projects/37e6e6ec-765c-4a13-bd6b-d7b85c6c4365/scratchpad/rm && rm -f food/* && sed -i \"s/^Q=.*/Q={'tapas':'tapas bar Barcelona counter','vermut':'vermut Barcelona'}/\" /dev/null && timeout 200 python3 -I -c pass", true},
		{"another command on the screen with a warning", "claude-2.1.311-bash-dangerous-rm-auto-deny.ansi.txt", "$ rm -rf /", false},
		{"another directory's command", "claude-2.1.311-bash-dangerous-rm-auto-deny.ansi.txt", "$ git push --force origin main", false},
	}
	for _, c := range cases {
		p := newPane(tui(t, c.screen))
		p.onSend = func(string) { p.set(tui(t, "claude-idle-placeholder.ansi.txt")) }
		err := Pick(p, newClock(), claude, PickWant{N: 1, Label: "Yes", Command: c.command})
		switch {
		case c.keys && err != nil, !c.keys && !errors.Is(err, ErrMenuChanged):
			t.Errorf("%s: %v", c.name, err)
		}
		if got := len(p.sent()) > 0; got != c.keys {
			t.Errorf("%s: keys %v", c.name, p.sent())
		}
	}
}
