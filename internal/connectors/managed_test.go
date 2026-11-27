package connectors

import (
	"context"
	"encoding/json"
	"errors"
	"strconv"
	"sync"
	"testing"
	"time"

	"github.com/ly-solutions/harnessly/internal/hubproto"
)

// managedPoller gives one new item per poll while on.
type managedPoller struct{}

var (
	managedMu    sync.Mutex
	managedItems int
)

func init() { Register(managedPoller{}) }

func (managedPoller) Spec() Spec {
	return Spec{ID: "managed-test", Kind: Feed, Title: T("t", "t"), Summary: T("t", "t"), Events: []string{"feed.item"},
		Fields: []Field{{ID: "x", Type: FieldText, Optional: true, Label: T("x", "x")}}}
}
func (managedPoller) Check(context.Context, Instance) (Account, error) { return Account{}, nil }
func (managedPoller) Interval(Instance) time.Duration                  { return time.Minute }
func (managedPoller) Poll(_ context.Context, _ Instance, from Cursor) ([]Event, Cursor, error) {
	managedMu.Lock()
	defer managedMu.Unlock()
	last, _ := strconv.Atoi(string(from))
	var evs []Event
	for i := last + 1; i <= managedItems; i++ {
		evs = append(evs, Event{Type: "feed.item", ID: "i" + strconv.Itoa(i)})
	}
	return evs, Cursor(strconv.Itoa(managedItems)), nil
}

// scriptedHub answers commits by a function and records them.
type scriptedHub struct {
	mu     sync.Mutex
	down   bool
	answer func(c hubproto.Commit) hubproto.CommitResult
	got    []hubproto.Commit
}

func (h *scriptedHub) Send(_ context.Context, b hubproto.SourcesBatch) (hubproto.SourcesAnswer, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.down {
		return hubproto.SourcesAnswer{}, errors.New("away")
	}
	var ans hubproto.SourcesAnswer
	for _, c := range b.Commits {
		h.got = append(h.got, c)
		ans.Commits = append(ans.Commits, h.answer(c))
	}
	return ans, nil
}

func managedRig(t *testing.T, hub *scriptedHub) (*Managed, hubproto.Binding) {
	t.Helper()
	svc := New(t.TempDir(), nil, nil)
	m := svc.Managed()
	m.Hub, m.Every, m.SendEvery, m.Caps = hub, 10*time.Millisecond, time.Hour, []string{}
	ctx, cancel := context.WithCancel(context.Background())
	t.Cleanup(func() { cancel(); m.Wait() })
	m.Start(ctx)
	b := hubproto.Binding{Connection: "c1", Epoch: 1, Kind: "connector", Config: map[string]string{"connector": "managed-test"}, SourceClass: hubproto.ClassCursor,
		Sources: []hubproto.BoundSource{{ID: "s1", Version: "v1", Spec: json.RawMessage(`{}`)}}}
	m.Bind(b)
	return m, b
}

// An old frame answered with a newer seq of the hub (the frames after it applied already): the executor drops what is
// applied and goes on with the next frame, without a reset or a poll from the start.
func TestManagedOldFrameAnsweredWithANewerSeqGoesOn(t *testing.T) {
	hub := &scriptedHub{down: true}
	m, _ := managedRig(t, hub)
	for i := 1; i <= 3; i++ {
		managedMu.Lock()
		managedItems = i
		managedMu.Unlock()
		waitFor(t, "frame "+strconv.Itoa(i), func() bool { n, _, _ := m.Chain("s1"); return n == i })
	}
	polls := m.Polls("s1")
	hub.mu.Lock()
	hub.down = false
	hub.answer = func(c hubproto.Commit) hubproto.CommitResult {
		if c.BaseSeq == 0 {
			// frames 0 and 1 were applied while their answers were lost
			return hubproto.CommitResult{Source: c.Source, CommitID: c.CommitID, Result: hubproto.CommitConflict, Seq: 2, State: &hubproto.SourceState{Seq: 2, Cursor: "2"}}
		}
		return hubproto.CommitResult{Source: c.Source, CommitID: c.CommitID, Result: hubproto.CommitOK, Seq: c.BaseSeq + 1}
	}
	hub.mu.Unlock()
	for range 3 {
		if _, err := m.SendOnce(context.Background()); err != nil {
			t.Fatal(err)
		}
	}
	n, seq, _ := m.Chain("s1")
	if n != 0 || seq != 3 {
		t.Fatalf("chain %d frames at seq %d, want empty at 3", n, seq)
	}
	hub.mu.Lock()
	defer hub.mu.Unlock()
	if len(hub.got) != 2 || hub.got[1].BaseSeq != 2 {
		t.Fatalf("commits %+v, want frame 0 then frame 2", hub.got)
	}
	if m.Polls("s1") < polls {
		t.Fatal("the source was restarted")
	}
}

// A machine whose hub never spoke the protocol sends nothing at all.
func TestManagedSendsNothingBeforeTheHubSpeaks(t *testing.T) {
	hub := &scriptedHub{answer: func(c hubproto.Commit) hubproto.CommitResult { return hubproto.CommitResult{} }}
	svc := New(t.TempDir(), nil, nil)
	m := svc.Managed()
	m.Hub = hub
	ctx, cancel := context.WithCancel(context.Background())
	defer func() { cancel(); m.Wait() }()
	m.Start(ctx)
	if sent, err := m.SendOnce(ctx); sent || err != nil {
		t.Fatalf("sent %v %v", sent, err)
	}
}

func TestDefaultMaterializeMergesTheConfigs(t *testing.T) {
	id, cfg, err := DefaultMaterialize(context.Background(), hubproto.Binding{Config: map[string]string{"connector": "rss", "every": "5"}},
		hubproto.BoundSource{ID: "s", Spec: json.RawMessage(`{"config":{"url":"https://example.com/f"}}`)})
	if err != nil || id != "rss" || cfg["url"] != "https://example.com/f" || cfg["every"] != "5" || cfg["connector"] != "" {
		t.Fatalf("%s %v %v", id, cfg, err)
	}
}
