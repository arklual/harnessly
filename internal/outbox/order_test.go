package outbox

import (
	"reflect"
	"testing"
	"time"

	"github.com/ly-solutions/harnessly/internal/wire"
)

// Client ids as the page makes them (UUIDv7): the first 48 bits are when the message was written.
const (
	made1 = "01900000-0001-7000-8000-000000000001"
	made2 = "01900000-0002-7000-8000-000000000002"
	made3 = "01900000-0003-7000-8000-000000000003"
)

func first(ch Change, _ wire.RefuseCode) Change { return ch }

func listed(b *Box, now time.Time) []string {
	ids := []string{}
	for _, m := range b.Messages(now) {
		ids = append(ids, m.ClientID)
	}
	return ids
}

// The first message's send was late on the road and the second came before it: the line is in the order they were
// written, and so are the lists of messages.
func TestASendThatCameLateStandsWhereItWasWritten(t *testing.T) {
	r := newRig(t, tui(t, "claude-busy-spinner.ansi.txt"), wire.StateWorking)
	for _, id := range []string{made2, made3, made1} {
		if code := r.send(id, "text of "+id, wire.ModeQueue); code != "" {
			t.Fatal(code)
		}
	}
	want := []string{made1, made2, made3}
	if got := r.box.Queue().Items; !reflect.DeepEqual(got, want) {
		t.Fatalf("queue %v", got)
	}
	if got := listed(r.box, r.clock.Now()); !reflect.DeepEqual(got, want) {
		t.Fatalf("messages %v", got)
	}
	r.pump()
	if st := r.state(made1); st.Position != 1 {
		t.Fatalf("%+v", st)
	}
	if st := r.state(made3); st.Position != 3 {
		t.Fatalf("%+v", st)
	}
}

// A message already typed into the agent is not overtaken: the late one only goes ahead of what still waits.
func TestALateSendDoesNotOvertakeWhatIsTyped(t *testing.T) {
	r := newRig(t, tui(t, "claude-idle-placeholder.ansi.txt"), wire.StateIdle)
	r.leaves()
	r.send(made2, "second", wire.ModeQueue)
	r.pump()
	if st := r.state(made2); st.K != wire.MsgInInput {
		t.Fatalf("%+v", st)
	}
	r.send(made3, "third", wire.ModeQueue)
	r.send(made1, "first", wire.ModeQueue)
	if got := r.box.Queue().Items; !reflect.DeepEqual(got, []string{made1, made3}) {
		t.Fatalf("queue %v", got)
	}
	if st := r.state(made2); st.K != wire.MsgInInput || r.box.InFlight() != made2 {
		t.Fatalf("%+v", st)
	}
}

// Ids that say nothing of their time (an older page, the runtime's own) keep the order they came in, and a late
// message never goes ahead of an urgent one.
func TestALineOfOtherIdsKeepsTheOrderOfArrival(t *testing.T) {
	r := newRig(t, tui(t, "claude-busy-spinner.ansi.txt"), wire.StateWorking)
	r.send("m2", "second", wire.ModeQueue)
	r.send("m1", "first", wire.ModeQueue)
	r.send(made2, "later", wire.ModeQueue)
	r.send(made1, "earlier", wire.ModeQueue)
	if got := r.box.Queue().Items; !reflect.DeepEqual(got, []string{"m2", "m1", made1, made2}) {
		t.Fatalf("queue %v", got)
	}

	u := newRig(t, tui(t, "claude-busy-spinner.ansi.txt"), wire.StateWorking)
	u.record(first(u.box.Send(Draft{ClientID: made2, Text: "/compact", Mode: wire.ModeQueue, Kind: wire.KindCommand}, u.agent.State, u.clock.Now())))
	u.send(made3, "now", wire.ModeNow)
	u.send(made1, "earlier", wire.ModeQueue)
	if got := u.box.Queue().Items; !reflect.DeepEqual(got, []string{made3, made1, made2}) {
		t.Fatalf("queue %v", got)
	}
}
