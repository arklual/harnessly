package prompts

import (
	"reflect"
	"strings"
	"testing"
)

// swallowingDriver is an idle Claude pane whose input line keeps a typed message until the agent has taken `lost`
// Enters more than it should: the first Enters land while it redraws and are swallowed.
type swallowingDriver struct {
	*recordingDriver
	idle, stuck string
	lost        int
	typed       bool
	enters      int
}

func (d *swallowingDriver) TypeLine(text string) error {
	d.calls = append(d.calls, "line:"+text)
	d.typed = true
	d.enters++
	return nil
}

func (d *swallowingDriver) Enter() error {
	d.calls = append(d.calls, "enter")
	d.enters++
	return nil
}

func (d *swallowingDriver) Capture() (string, bool) {
	if d.typed && d.enters <= d.lost {
		return d.stuck, true
	}
	return d.idle, true
}

func withInput(t *testing.T, text string) string {
	t.Helper()
	draft := tui(t, "claude-input-draft.ansi.txt")
	if !strings.Contains(draft, "half-typed text") {
		t.Fatal("the draft fixture changed")
	}
	return strings.Replace(draft, "half-typed text", text, 1)
}

func TestALostEnterIsPressedAgain(t *testing.T) {
	reg := NewRegistry(newFakeClock(), nil)
	d := &swallowingDriver{recordingDriver: newDriver(""), idle: tui(t, "claude-idle-placeholder.ansi.txt"), stuck: withInput(t, "Как дела"), lost: 1}
	if got := Deliver(item(nil), d, reg, false, ""); got != OutcomeSent || !reflect.DeepEqual(d.calls, []string{"line:Как дела", "enter"}) {
		t.Fatalf("%v %v", got, d.calls)
	}
}

func TestAMessageStuckInTheInputIsNotCountedAsSent(t *testing.T) {
	reg := NewRegistry(newFakeClock(), nil)
	d := &swallowingDriver{recordingDriver: newDriver(""), idle: tui(t, "claude-idle-placeholder.ansi.txt"), stuck: withInput(t, "Как дела"), lost: 100}
	if got := Deliver(item(nil), d, reg, false, ""); got != OutcomeFailed || !reflect.DeepEqual(d.calls, []string{"line:Как дела", "enter", "enter"}) {
		t.Fatalf("stuck: %v %v", got, d.calls)
	}
	// The next try finds the text as its own: it presses Enter, never types the message a second time.
	d.calls, d.lost = nil, d.enters
	if got := Deliver(item(nil), d, reg, false, ""); got != OutcomeSent || !reflect.DeepEqual(d.calls, []string{"enter"}) {
		t.Fatalf("retry: %v %v", got, d.calls)
	}
}

func TestSomeoneElsesDraftStillBlocks(t *testing.T) {
	reg := NewRegistry(newFakeClock(), nil)
	d := lineDriver{newDriver(withInput(t, "half-typed text"))}
	if got := Deliver(item(func(i *Item) { i.Text = "x" }), d, reg, false, ""); got != OutcomeBlocked || len(d.calls) != 0 {
		t.Fatalf("%v %v", got, d.calls)
	}
}

func TestAnAgentOfUnknownStateTakesTheQueueWhenItsScreenIsReady(t *testing.T) {
	deliver := func(screen, foreground string) ([]string, int) {
		r := newRig(t, tui(t, screen), Tab{CliState: StateUnknown})
		r.panes.mu.Lock()
		r.panes.current = foreground
		r.panes.mu.Unlock()
		it, _ := r.svc.Queue().Add("tab-1", "сразу", nil)
		r.svc.TakeNewPrompt("tab-1", it.ID)
		r.clock.Advance(0)
		return r.panes.sent(), len(queueTexts(r, "tab-1"))
	}
	if sent, left := deliver("claude-idle-placeholder.ansi.txt", "claude"); !reflect.DeepEqual(sent, []string{"line:сразу"}) || left != 0 {
		t.Fatalf("agent ready: sent %v, left %d", sent, left)
	}
	// A working screen still waits, whatever the state says.
	if sent, left := deliver("claude-busy-spinner.ansi.txt", "claude"); len(sent) != 0 || left != 1 {
		t.Fatalf("busy screen: sent %v", sent)
	}
	// A bare shell, or a pane tmux says nothing about, never gets the text: it would run as a command.
	for _, shell := range []string{"zsh", "bash", ""} {
		if sent, left := deliver("claude-idle-placeholder.ansi.txt", shell); len(sent) != 0 || left != 1 {
			t.Fatalf("foreground %q: sent %v", shell, sent)
		}
	}
}
