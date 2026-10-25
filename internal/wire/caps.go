package wire

import (
	"net/http"
	"slices"
	"strings"
)

// Cap is an optional part of the frames that a page says it reads. The page decodes strictly and an open tab keeps
// its build after a new runtime ships, so the runtime sends a newer field or value only to a page that asked for it.
// A page asks in the socket's address (?caps=delegation,...), not in hello: a runtime older than the page refuses any
// field of hello it does not know, and ignores a query it does not read. Its HTTP calls that carry such a part name
// the caps the same way.
type Cap string

// CapDelegation: the page reads Conversation.ParentID and RuntimeSettings.Delegation (README 63).
const CapDelegation Cap = "delegation"

// Caps is what a page reads.
type Caps struct {
	Delegation bool
}

// CapsOf reads the caps a page named in its request's address; an unknown one is ignored.
func CapsOf(r *http.Request) Caps {
	var names []string
	for _, v := range r.URL.Query()["caps"] {
		names = append(names, strings.Split(v, ",")...)
	}
	return Caps{Delegation: slices.Contains(names, string(CapDelegation))}
}

// AllCaps reads every optional part.
var AllCaps = Caps{Delegation: true}

// olderCaps is every Caps short of AllCaps that a page may have: the forms an event can go out in besides its own.
var olderCaps = []Caps{{}}

// eventFor is e as a page with caps gets it, and whether it differs from e.
func eventFor(e Event, caps Caps) (Event, bool) {
	changed := false
	if !caps.Delegation {
		if up, ok := e.(ConversationUpsertEv); ok && up.Conv.ParentID != nil {
			up.Conv.ParentID = nil
			e, changed = up, true
		}
	}
	return e, changed
}

// snapshotFor is f as a page with caps gets it; f itself is never changed.
func snapshotFor(f SnapshotFrame, caps Caps) SnapshotFrame {
	if !caps.Delegation && f.Convs != nil && slices.ContainsFunc(f.Convs.Conversations, delegated) {
		cs := *f.Convs
		cs.Conversations = slices.Clone(cs.Conversations)
		for i := range cs.Conversations {
			cs.Conversations[i].ParentID = nil
		}
		f.Convs = &cs
	}
	return f
}

func delegated(c Conversation) bool { return c.ParentID != nil }

// settingsFor is s as a page with caps reads it.
func settingsFor(s RuntimeSettings, caps Caps) RuntimeSettings {
	if !caps.Delegation {
		s.Delegation = nil
	}
	return s
}
