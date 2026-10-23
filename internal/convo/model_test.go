package convo

import (
	"context"
	"reflect"
	"strings"
	"testing"

	"github.com/ly-solutions/harnessly/internal/wire"
)

// agentSays plays Claude answering the commands typed into its box with the line it prints.
func (r *rig) agentSays(answers map[string]string) {
	r.pane.onSend = func(call string) {
		if line, ok := answers[strings.TrimPrefix(call, "line:")]; ok && strings.HasPrefix(call, "line:") {
			r.pane.screen = tui(r.t, "claude-idle-placeholder.ansi.txt") + "\n  ⎿  " + line + "\n"
		}
	}
}

func (r *rig) modelOf() *wire.Model {
	r.t.Helper()
	cs, err := r.rt.Conversations(context.Background())
	if err != nil {
		r.t.Fatal(err)
	}
	for _, c := range cs.Conversations {
		if c.ID == r.id {
			return c.Model
		}
	}
	r.t.Fatal("no conversation")
	return nil
}

func TestAnIdleClaudeSwitchesModelAndEffort(t *testing.T) {
	r := newRig(t)
	r.open()
	r.settle(wire.StateReady)
	low := wire.EffortLow
	r.agentSays(map[string]string{"/model sonnet": "Set model to Sonnet 5", "/effort low": "Set effort level to low"})
	res := r.do(wire.ModelCmd{OpID: "mo1", ID: r.id, Model: "sonnet", Effort: &low})
	if res.R != wire.ResultAccepted || res.Ch != wire.ChannelConvs || res.Rev == nil {
		t.Fatalf("%+v", res)
	}
	if got := r.pane.calls; !reflect.DeepEqual(got, []string{"line:/model sonnet", "line:/effort low"}) {
		t.Fatalf("%v", got)
	}
	if m := r.modelOf(); m == nil || m.ID != "sonnet" || m.Effort == nil || *m.Effort != wire.EffortLow {
		t.Fatalf("%+v", m)
	}
	// The record's change went out on convs, ahead of the seq the answer names.
	ups := r.events(wire.EvConversationUpsert)
	last := ups[len(ups)-1]
	if last.seq != res.Seq || last.e.(wire.ConversationUpsertEv).Conv.Model.ID != "sonnet" {
		t.Fatalf("answer seq %d, last upsert %+v", res.Seq, last)
	}
}

func TestOnlyTheEffortChangesWhenTheModelIsTheSame(t *testing.T) {
	r := newRig(t)
	r.open()
	r.settle(wire.StateReady)
	r.agentSays(map[string]string{"/model opus": "Set model to Opus 5.5", "/effort high": "Set effort level to high"})
	high := wire.EffortHigh
	if res := r.do(wire.ModelCmd{OpID: "mo1", ID: r.id, Model: "opus"}); res.R != wire.ResultAccepted {
		t.Fatalf("%+v", res)
	}
	r.pane.calls = nil
	if res := r.do(wire.ModelCmd{OpID: "mo2", ID: r.id, Model: "opus", Effort: &high}); res.R != wire.ResultAccepted {
		t.Fatalf("%+v", res)
	}
	if got := r.pane.calls; !reflect.DeepEqual(got, []string{"line:/effort high"}) {
		t.Fatalf("%v", got)
	}
	r.pane.calls = nil
	if res := r.do(wire.ModelCmd{OpID: "mo3", ID: r.id, Model: "opus", Effort: &high}); res.R != wire.ResultAccepted || len(r.pane.calls) != 0 {
		t.Fatalf("a model already set is typed again: %+v %v", res, r.pane.calls)
	}
}

func TestAModelIsNotSwitchedUnderAWorkingAgent(t *testing.T) {
	r := newRig(t)
	r.open()
	r.settle(wire.StateReady)
	r.busy()
	r.send("m1", "work", wire.ModeQueue)
	res := r.do(wire.ModelCmd{OpID: "mo1", ID: r.id, Model: "sonnet"})
	if res.R != wire.ResultRefused || res.Code != wire.RefuseAgentWorking {
		t.Fatalf("%+v", res)
	}
	for _, c := range r.pane.calls {
		if strings.Contains(c, "/model") {
			t.Fatalf("typed into a working agent: %v", r.pane.calls)
		}
	}
}

func TestAModelTheAgentDoesNotTakeIsRefusedAndNotRecorded(t *testing.T) {
	r := newRig(t)
	r.open()
	r.settle(wire.StateReady)
	res := r.do(wire.ModelCmd{OpID: "mo1", ID: r.id, Model: "ghost"}) // the screen never says «Set model to»
	if res.R != wire.ResultRefused || res.Code != wire.RefuseInternal {
		t.Fatalf("%+v", res)
	}
	if m := r.modelOf(); m != nil {
		t.Fatalf("recorded %+v", m)
	}
}

func TestACodexConversationHasNoModelCommand(t *testing.T) {
	r := newRig(t)
	r.rt.Import([]ImportTab{{ID: "tab-cx", Session: "s1", Title: "x", Provider: wire.ProviderCodex, Cwd: "/w", TranscriptPath: r.path}}, nil)
	if res := r.do(wire.ModelCmd{OpID: "mo1", ID: "tab-cx", Model: "gpt-5"}); res.R != wire.ResultRefused || res.Code != wire.RefuseUnsupported {
		t.Fatalf("%+v", res)
	}
}

func TestAnEffortTheModelDoesNotTakeIsRefusedBeforeAnyKey(t *testing.T) {
	r := newRig(t)
	r.rt.d.Models = func(wire.Provider) []wire.AgentModel {
		return []wire.AgentModel{{ID: "haiku", Label: "Haiku", Efforts: []wire.Effort{}}, {ID: "opus", Label: "Opus", Efforts: wire.Efforts}}
	}
	r.open()
	r.settle(wire.StateReady)
	low := wire.EffortLow
	if res := r.do(wire.ModelCmd{OpID: "mo1", ID: r.id, Model: "haiku", Effort: &low}); res.R != wire.ResultRefused || res.Code != wire.RefuseOptionUnknown {
		t.Fatalf("%+v", res)
	}
	if res := r.do(wire.ModelCmd{OpID: "mo2", ID: r.id, Model: "Opus;rm"}); res.R != wire.ResultRefused || res.Code != wire.RefuseBadRequest {
		t.Fatalf("%+v", res)
	}
	if len(r.pane.calls) != 0 {
		t.Fatalf("%v", r.pane.calls)
	}
}
