package automations

import (
	"context"
	"strings"
	"testing"

	"github.com/ly-solutions/harnessly/internal/hub/store"
)

// A connector's event from a machine (automations.event) queues a run of its owner's rule only, once per fingerprint,
// and the hub keeps no text of the letter or message even when a machine sends it.
func TestMachineConnectorEvent(t *testing.T) {
	s := newSvc(t, noon())
	ctx := context.Background()
	mine, ok, err := s.addRule(ctx, Rule{OwnerID: "u1", Name: "feed", Trigger: Trigger{Source: "feed", Filter: map[string]any{"type": "feed.item"}}, PromptTemplate: "read it", Model: "sonnet", Enabled: true})
	if err != nil || !ok {
		t.Fatal(err)
	}
	if _, ok, err := s.addRule(ctx, Rule{OwnerID: "u2", Name: "other", Trigger: Trigger{Source: "feed"}, PromptTemplate: "x", Model: "sonnet", Enabled: true}); err != nil || !ok {
		t.Fatal(err)
	}
	m := store.Machine{ID: "m1", CreatedBy: "u1"}
	raw := []byte(`{"source":"feed","fingerprint":"rss:c1:g1","data":{"type":"feed.item","connection":"c1","title":"secret subject","excerpt":"the whole letter","ref":"harnessly connector read c1 item id=g1"}}`)
	results, err := s.machineEvent(ctx, m, raw)
	if err != nil {
		t.Fatal(err)
	}
	if len(results) != 1 || results[0]["ruleId"] != mine.ID || results[0]["queued"] != true {
		t.Fatalf("results: %v", results)
	}
	again, err := s.machineEvent(ctx, m, raw)
	if err != nil || len(again) != 1 || again[0]["queued"] == true {
		t.Fatalf("the same fingerprint queued twice: %v %v", again, err)
	}
	run, err := s.runByID(ctx, results[0]["runId"].(string))
	if err != nil {
		t.Fatal(err)
	}
	got := string(run.EventPayload)
	if strings.Contains(got, "secret subject") || strings.Contains(got, "the whole letter") || !strings.Contains(got, `"ref"`) {
		t.Fatalf("the hub kept text: %s", got)
	}
	if _, err := s.machineEvent(ctx, m, []byte(`{"source":"schedule","fingerprint":"x","data":{}}`)); err == nil {
		t.Fatal("a reserved source was taken")
	}
	if _, err := s.machineEvent(ctx, store.Machine{ID: "m2"}, raw); err == nil {
		t.Fatal("a machine without an owner was taken")
	}
}
