package connections

import (
	"context"
	"errors"
	"testing"
)

func TestReadToolsFollowCapabilities(t *testing.T) {
	s := &Service{}
	names := func(c Conn) (out []string) {
		for _, t := range s.ReadTools(c) {
			out = append(out, t.Name)
		}
		return out
	}
	if got := names(Conn{Capabilities: []Capability{Issues}}); len(got) != 3 || got[0] != "projects" {
		t.Fatalf("tracker tools %v", got)
	}
	if got := names(Conn{Capabilities: []Capability{Pages}}); len(got) != 2 || got[0] != "search_pages" {
		t.Fatalf("wiki tools %v", got)
	}
	if got := names(Conn{}); len(got) != 0 {
		t.Fatalf("no capability, tools %v", got)
	}
	ctx := context.Background()
	if _, err := s.CallRead(ctx, Conn{Capabilities: []Capability{Pages}}, "issue", []byte(`{"key":"X-1"}`)); !errors.Is(err, ErrUnsupported) {
		t.Fatalf("an issue read of a wiki: %v", err)
	}
	if _, err := s.CallRead(ctx, Conn{Capabilities: []Capability{Issues}}, "create_issue", nil); !errors.Is(err, ErrUnsupported) {
		t.Fatalf("a write: %v", err)
	}
	if _, err := s.CallRead(ctx, Conn{}, "page", []byte(`[]`)); err == nil {
		t.Fatal("arguments that are not an object")
	}
}
