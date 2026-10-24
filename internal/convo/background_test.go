package convo

import (
	"errors"
	"slices"
	"sync"
	"testing"
	"time"

	"github.com/ly-solutions/harnessly/internal/wire"
)

// fakeBackground is the agent's background work, as the test sets it, and the stops asked of it.
type fakeBackground struct {
	mu      sync.Mutex
	tasks   []wire.BackgroundTask
	panes   []string
	stopped []string
	failing error
}

func (f *fakeBackground) Tasks(_ wire.Conversation, pane string) []wire.BackgroundTask {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.panes = append(f.panes, pane)
	return slices.Clone(f.tasks)
}

func (f *fakeBackground) Stop(_ wire.Conversation, id string) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.failing != nil {
		return f.failing
	}
	f.stopped = append(f.stopped, id)
	return nil
}

func (f *fakeBackground) set(tasks ...wire.BackgroundTask) {
	f.mu.Lock()
	f.tasks = tasks
	f.mu.Unlock()
}

func shell(id, title string, at wire.Ms) wire.BackgroundTask {
	return wire.BackgroundTask{ID: id, ConversationID: convID, Kind: wire.BgCommand, Title: title, StartedAt: at,
		Status: wire.BgStatusRunning, Stoppable: true}
}

func (r *rig) withBackground(f *fakeBackground) {
	r.rt.d.Background = f
}

func (r *rig) bgEvents() []string {
	var out []string
	for _, p := range r.pub.all {
		switch e := p.e.(type) {
		case wire.BackgroundUpsertEv:
			out = append(out, "upsert:"+e.Task.ID+":"+string(e.Task.Status))
		case wire.BackgroundRemovedEv:
			out = append(out, "removed:"+e.ID)
		}
	}
	return out
}

func TestBackgroundTasksComeAndGo(t *testing.T) {
	r := newRig(t)
	f := &fakeBackground{}
	r.withBackground(f)
	r.open()
	r.settle(wire.StateReady)

	f.set(shell("b1", "npm run dev", 1_800_000_000_500))
	r.tick(bgEvery)
	if got := r.snap().Background; len(got) != 1 || got[0].ID != "b1" || got[0].Status != wire.BgStatusRunning {
		t.Fatalf("%+v", got)
	}
	// The same list again says nothing; a second task goes out whole, ahead of nothing it already had.
	r.tick(bgEvery)
	f.set(shell("b1", "npm run dev", 1_800_000_000_500), shell("b2", "tail -f log", 1_800_000_000_900))
	r.tick(bgEvery)
	if got := r.bgEvents(); !slices.Equal(got, []string{"upsert:b1:running", "upsert:b2:running"}) {
		t.Fatalf("%v", got)
	}
	f.set(shell("b2", "tail -f log", 1_800_000_000_900))
	r.tick(bgEvery)
	if got := r.bgEvents(); !slices.Equal(got, []string{"upsert:b1:running", "upsert:b2:running", "removed:b1"}) {
		t.Fatalf("%v", got)
	}
	if got := r.snap().Background; len(got) != 1 || got[0].ID != "b2" {
		t.Fatalf("%+v", got)
	}
	if len(f.panes) == 0 || f.panes[len(f.panes)-1] == "" {
		t.Fatalf("the task read was not given the screen: %q", f.panes)
	}
}

func TestATaskOnlyTheFooterKnowsKeepsItsFirstTime(t *testing.T) {
	r := newRig(t)
	f := &fakeBackground{}
	r.withBackground(f)
	r.open()
	r.settle(wire.StateReady)
	unnamed := shell("shell-0", "", 0)
	f.set(unnamed)
	r.tick(bgEvery)
	first := r.snap().Background[0].StartedAt
	if first == 0 {
		t.Fatalf("%+v", r.snap().Background)
	}
	r.tick(bgEvery)
	f.set(unnamed)
	r.tick(bgEvery)
	if got := r.snap().Background[0].StartedAt; got != first || len(r.bgEvents()) != 1 {
		t.Fatalf("started %d then %d; %v", first, got, r.bgEvents())
	}
}

func TestStoppingATaskShowsItStoppedUntilTheAgentDropsIt(t *testing.T) {
	r := newRig(t)
	f := &fakeBackground{}
	r.withBackground(f)
	r.open()
	r.settle(wire.StateReady)
	f.set(shell("b1", "npm run dev", 1_800_000_000_500))
	r.tick(bgEvery)

	res := r.do(wire.BgStopCmd{OpID: "st1", ConversationID: r.id, TaskID: "b1"})
	if res.R != wire.ResultAccepted || res.Ch != wire.ConvChannel(r.id) || !slices.Equal(f.stopped, []string{"b1"}) {
		t.Fatalf("%+v %v", res, f.stopped)
	}
	ups := r.events(wire.EvBackgroundUpsert)
	last := ups[len(ups)-1]
	if task := last.e.(wire.BackgroundUpsertEv).Task; task.Status != wire.BgStatusStopped || task.EndedAt == nil || task.Stoppable || last.seq != res.Seq {
		t.Fatalf("answer seq %d, last upsert %+v", res.Seq, last)
	}
	// The agent still lists it: it stays stopped, and nothing more goes out.
	r.tick(bgEvery)
	if got := r.snap().Background; len(got) != 1 || got[0].Status != wire.BgStatusStopped || len(r.bgEvents()) != 2 {
		t.Fatalf("%+v %v", got, r.bgEvents())
	}
	// Stopped again: accepted, nothing is killed twice.
	if res := r.do(wire.BgStopCmd{OpID: "st2", ConversationID: r.id, TaskID: "b1"}); res.R != wire.ResultAccepted || len(f.stopped) != 1 {
		t.Fatalf("%+v %v", res, f.stopped)
	}
	f.set()
	r.tick(bgEvery)
	if got := r.snap().Background; len(got) != 0 {
		t.Fatalf("%+v", got)
	}
}

func TestATaskThatCannotBeStoppedIsRefused(t *testing.T) {
	r := newRig(t)
	f := &fakeBackground{}
	r.withBackground(f)
	r.open()
	r.settle(wire.StateReady)
	sub := wire.BackgroundTask{ID: "a1", ConversationID: convID, Kind: wire.BgSubagent, Title: "review", StartedAt: 1_800_000_000_100,
		Status: wire.BgStatusRunning}
	f.set(sub, shell("b1", "npm run dev", 1_800_000_000_500))
	r.tick(bgEvery)
	for id, want := range map[string]wire.RefuseCode{"a1": wire.RefuseUnsupported, "nope": wire.RefuseNotFound} {
		if res := r.do(wire.BgStopCmd{OpID: "st-" + id, ConversationID: r.id, TaskID: id}); res.R != wire.ResultRefused || res.Code != want {
			t.Errorf("%s: %+v", id, res)
		}
	}
	f.failing = errors.New("no process")
	if res := r.do(wire.BgStopCmd{OpID: "st-b1", ConversationID: r.id, TaskID: "b1"}); res.R != wire.ResultRefused || res.Code != wire.RefuseInternal {
		t.Fatalf("%+v", res)
	}
	if got := r.snap().Background; got[1].Status != wire.BgStatusRunning && got[0].Status != wire.BgStatusRunning {
		t.Fatalf("a task that did not stop shows stopped: %+v", got)
	}
}

func TestTheTasksOfAnAgentThatLeftLeaveWithIt(t *testing.T) {
	r := newRig(t)
	f := &fakeBackground{}
	r.withBackground(f)
	r.open()
	r.settle(wire.StateReady)
	f.set(shell("b1", "npm run dev", 1_800_000_000_500))
	r.tick(bgEvery)
	r.machine.probes["s1"] = Probe{}
	for range 5 {
		r.tick(10 * time.Second)
	}
	if st := r.state(); st.K != wire.StateGone {
		t.Fatalf("%+v", st)
	}
	if got := r.snap().Background; len(got) != 0 {
		t.Fatalf("%+v", got)
	}
}

func TestTheRecordCountsTheSubagentsStillRunning(t *testing.T) {
	r := newRig(t)
	f := &fakeBackground{}
	r.withBackground(f)
	r.open()
	r.settle(wire.StateReady)
	agents := func() int {
		cs, err := r.rt.Conversations(t.Context())
		if err != nil || len(cs.Conversations) != 1 {
			t.Fatalf("%v %+v", err, cs.Conversations)
		}
		return cs.Conversations[0].BgAgents
	}
	sub := func(id string) wire.BackgroundTask {
		task := shell(id, "Explore", 1_800_000_000_500)
		task.Kind = wire.BgSubagent
		return task
	}
	// A shell is not an agent the chat waits for.
	f.set(shell("b1", "npm run dev", 1_800_000_000_400))
	r.tick(bgEvery)
	if n := agents(); n != 0 {
		t.Fatalf("a shell counted: %d", n)
	}
	f.set(shell("b1", "npm run dev", 1_800_000_000_400), sub("a1"), sub("a2"))
	r.tick(bgEvery)
	if n := agents(); n != 2 {
		t.Fatalf("two subagents run: %d", n)
	}
	f.set(shell("b1", "npm run dev", 1_800_000_000_400), sub("a2"))
	r.tick(bgEvery)
	if n := agents(); n != 1 {
		t.Fatalf("one is left: %d", n)
	}
	f.set()
	r.tick(bgEvery)
	if n := agents(); n != 0 {
		t.Fatalf("none is left: %d", n)
	}
}
