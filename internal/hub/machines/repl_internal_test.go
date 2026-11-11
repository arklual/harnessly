package machines

import (
	"context"
	"encoding/json"
	"errors"
	"testing"

	"github.com/ly-solutions/harnessly/internal/hub/store"
	"github.com/ly-solutions/harnessly/internal/hubproto"
)

type batchHistory struct{ live, backfill int }

func (*batchHistory) Connected(store.Machine, []string)                        {}
func (*batchHistory) Live(context.Context, store.Machine, json.RawMessage)     {}
func (*batchHistory) Backfill(context.Context, store.Machine, json.RawMessage) {}
func (h *batchHistory) LiveBatch(context.Context, store.Machine, json.RawMessage) error {
	h.live++
	return nil
}
func (h *batchHistory) BackfillBatch(context.Context, store.Machine, json.RawMessage) error {
	h.backfill++
	return errors.New("not now")
}

type oldHistory struct{}

func (oldHistory) Connected(store.Machine, []string)                        {}
func (oldHistory) Live(context.Context, store.Machine, json.RawMessage)     {}
func (oldHistory) Backfill(context.Context, store.Machine, json.RawMessage) {}

// The chats go as batches only when the agent says it can and the hub keeps them as batches; any other link keeps the
// old events, which the hub still takes.
func TestBatchesOnlyForAnAgentThatSpeaksThem(t *testing.T) {
	h := &batchHistory{}
	s := &Service{history: h}
	m := store.Machine{ID: "m1", CreatedBy: "u1"}
	both := []string{hubproto.FeatureHistory, hubproto.FeatureRepl}
	if s.replHandlers(m, []string{hubproto.FeatureHistory}) != nil {
		t.Error("batches for an agent without the feature")
	}
	if s.replHandlers(store.Machine{ID: "m1"}, both) != nil {
		t.Error("batches for a machine whose chats have no owner")
	}
	if (&Service{history: oldHistory{}}).replHandlers(m, both) != nil {
		t.Error("batches for a history that cannot store them")
	}
	hs := s.replHandlers(m, both)
	if len(hs) != 2 || hs[hubproto.ReplHistoryEvents] == nil || hs[hubproto.ReplHistoryBackfill] == nil {
		t.Fatalf("handlers %v", hs)
	}
	if err := hs[hubproto.ReplHistoryEvents](context.Background(), nil); err != nil || h.live != 1 {
		t.Fatalf("live %d %v", h.live, err)
	}
	if err := hs[hubproto.ReplHistoryBackfill](context.Background(), nil); err == nil || h.backfill != 1 {
		t.Fatalf("a backfill not stored must be sent again: %v", err)
	}
	if !bulkEvent(hubproto.EventReplBatch) || !bulkEvent(hubproto.EventHistoryBackfill) {
		t.Error("the batches and the old frames go on the bulk queue")
	}
	if s.Repl() == nil || s.Repl() != s.Repl() {
		t.Error("one measure per service")
	}
}
