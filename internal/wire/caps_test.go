package wire_test

import (
	"testing"

	"github.com/ly-solutions/harnessly/internal/wire"
)

// A chat's parent goes only to a page that reads it; another page gets the same event, seq for seq, without it.
func TestParentGoesOnlyToAPageThatReadsIt(t *testing.T) {
	g := newRig(t, 0)
	pages := map[string]*sock{"delegation": g.dialWith("delegation"), "": g.dialWith("voice")}
	seqs := map[string]int64{}
	for caps, s := range pages {
		s.hello()
		s.send(wire.SubFrame{Ch: wire.ChannelConvs})
		seqs[caps] = s.snapshot(wire.ChannelConvs).Seq
	}
	parent := g.cmd(wire.OpConversationCreate, wire.ConversationCreateCmd{OpID: "p", Cwd: "/tmp", Provider: wire.ProviderClaude}).ID
	res := g.cmd(wire.OpConversationCreate, wire.ConversationCreateCmd{OpID: "k", Cwd: "/tmp", Provider: wire.ProviderClaude, ParentID: *parent})
	kid := *res.ID
	for caps, s := range pages {
		var got *wire.Conversation
		evs := s.until(wire.ChannelConvs, seqs[caps], func(e wire.Event) bool {
			up, ok := e.(wire.ConversationUpsertEv)
			if ok && up.Conv.ID == kid {
				got = &up.Conv
			}
			return got != nil
		})
		seqs[caps] = evs[len(evs)-1].Seq
		if (got.ParentID != nil) != (caps == "delegation") || (got.ParentID != nil && *got.ParentID != *parent) {
			t.Fatalf("page with caps %q: parentId %v", caps, got.ParentID)
		}
	}
	if seqs["delegation"] != seqs[""] {
		t.Fatalf("both pages are at the same seq: %v", seqs)
	}
	// The snapshot of a page that comes later is cut the same way.
	for caps, want := range map[string]bool{"delegation": true, "": false} {
		s := g.dialWith(caps)
		s.hello()
		s.send(wire.SubFrame{Ch: wire.ChannelConvs})
		for _, c := range s.snapshot(wire.ChannelConvs).Convs.Conversations {
			if c.ID == kid && (c.ParentID != nil) != want {
				t.Fatalf("snapshot for caps %q: parentId %v", caps, c.ParentID)
			}
		}
	}
}
