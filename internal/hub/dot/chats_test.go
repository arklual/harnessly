package dot

import (
	"context"
	"encoding/json"
	"testing"
	"time"
)

func putChat(t *testing.T, s *Service, conv, title string, test bool, active time.Time) {
	t.Helper()
	rec, _ := json.Marshal(map[string]any{"id": conv, "title": title, "test": test})
	ms := active.UnixMilli()
	if _, err := s.d.DB.Exec(context.Background(), `INSERT INTO history_conversations
		(machine_id, conv_id, owner_id, record, last_activity_ms, updated_at) VALUES (?, ?, ?, ?, ?, ?)`,
		"m1", conv, "u1", string(rec), ms, ms); err != nil {
		t.Fatal(err)
	}
}

// HRN-1914: an event about a task the person works on in an open chat is cut by the hub's own code, with no worker
// queued and no caller-supplied activeChatRefs; a check chat of an agent and a chat idle past the window do not count.
func TestIngestSkipsTaskOfOpenChat(t *testing.T) {
	s, _, now, _ := setupDot(t)
	ctx := context.Background()
	putChat(t, s, "c-open", "HRN-1914: будильник Дота", false, *now)
	putChat(t, s, "c-test", "Проверка HRN-2001", true, *now)
	putChat(t, s, "c-old", "HRN-2002 разбор", false, now.Add(-ActiveChatWindow-time.Minute))

	ev := DeltaEvent{Source: "youtrack", ExternalRef: "hrn-1914", ExternalStatus: "In Progress", Title: "Комментарий", UpdatedAt: now.UnixMilli()}
	dec, run, err := s.IngestDelta(ctx, "u1", ev)
	if err != nil || dec.Allow || dec.Reason != "skipped_active_chat" || run != nil {
		t.Fatalf("event of a task in an open chat must be cut by code, got %+v run=%v err=%v", dec, run, err)
	}
	// No externalRef: the key in the title is enough.
	ev = DeltaEvent{Source: "gitlab", Title: "HRN-1914 pipeline", Text: "red", UpdatedAt: now.UnixMilli()}
	if dec, _, _ := s.IngestDelta(ctx, "u1", ev); dec.Reason != "skipped_active_chat" {
		t.Fatalf("title key of an open chat must be cut, got %+v", dec)
	}
	for _, ref := range []string{"HRN-2001", "HRN-2002"} {
		ev = DeltaEvent{Source: "youtrack", ExternalRef: ref, ExternalStatus: "Open", Title: "Новая задача", UpdatedAt: now.UnixMilli()}
		dec, run, err := s.IngestDelta(ctx, "u1", ev)
		if err != nil || !dec.Allow || run == nil {
			t.Fatalf("%s: test chat / idle chat must not hold the task, got %+v run=%v err=%v", ref, dec, run, err)
		}
	}
	// Done is cut before any chat is read.
	ev = DeltaEvent{Source: "youtrack", ExternalRef: "HRN-3000", ExternalStatus: "Done", Title: "x", UpdatedAt: now.UnixMilli()}
	if dec, run, _ := s.IngestDelta(ctx, "u1", ev); dec.Allow || run != nil {
		t.Fatalf("Done must be cut, got %+v", dec)
	}
}

func TestAutoLinkChatsSweep(t *testing.T) {
	s, _, now, _ := setupDot(t)
	ctx := context.Background()
	c, err := s.CreateWatchItem(ctx, "u1", WatchItem{Kind: KindCase, Title: "Дот", ExternalRef: "HRN-1914"})
	if err != nil {
		t.Fatal(err)
	}
	putChat(t, s, "c1", "Делаю HRN-1914", false, *now)
	putChat(t, s, "c2", "Про другое HRN-7", false, *now)
	if err := s.AutoLinkChats(ctx); err != nil {
		t.Fatal(err)
	}
	links, err := s.ListItemLinks(ctx, "u1", c.ID)
	if err != nil || len(links) != 1 || links[0].RefID != "c1" || links[0].RefKind != RefChat {
		t.Fatalf("want c1 linked to the case, got %+v err=%v", links, err)
	}
	items, _ := s.ListWatchItems(ctx, "u1")
	if len(items) != 1 {
		t.Fatalf("sweep must not create cases, got %d items", len(items))
	}
	// The next sweep reads only what changed after the first one.
	*now = now.Add(TickEvery)
	putChat(t, s, "c3", "HRN-1914 ревью", false, *now)
	if err := s.AutoLinkChats(ctx); err != nil {
		t.Fatal(err)
	}
	if links, _ := s.ListItemLinks(ctx, "u1", c.ID); len(links) != 2 {
		t.Fatalf("want 2 links after the second sweep, got %+v", links)
	}
}
