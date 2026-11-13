package sessionaccounts

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// A noted session keeps its account over a restart; a session nobody noted has none.
func TestASessionKeepsItsAccountOverARestart(t *testing.T) {
	path := filepath.Join(t.TempDir(), "v2", "session-accounts.jsonl")
	s := &Store{Path: path}
	if err := s.Note("claude", "s-1", "x-kimi-work", "Kimi рабочий"); err != nil {
		t.Fatal(err)
	}
	if err := s.Note("claude", "s-1", "x-kimi-work", "Kimi рабочий"); err != nil {
		t.Fatal(err)
	}
	raw, _ := os.ReadFile(path)
	if n := strings.Count(string(raw), "\n"); n != 1 {
		t.Fatalf("the same account was written %d times", n)
	}
	again := &Store{Path: path}
	if e, ok := again.Of("claude", "s-1"); !ok || e.Account != "x-kimi-work" || e.Label != "Kimi рабочий" {
		t.Fatalf("after a restart: %+v %v", e, ok)
	}
	if _, ok := again.Of("claude", "s-2"); ok {
		t.Fatal("a session nobody noted has an account")
	}
	if _, ok := again.Of("codex", "s-1"); ok {
		t.Fatal("another agent's session of the same id has the account")
	}
}

// The account's name as it is now replaces the one noted before, and a line cut short is left out.
func TestTheLastNoteWinsAndABrokenLineIsLeftOut(t *testing.T) {
	path := filepath.Join(t.TempDir(), "session-accounts.jsonl")
	s := &Store{Path: path}
	_ = s.Note("claude", "s-1", "kimi-code", "Kimi Code")
	_ = s.Note("claude", "s-1", "kimi-code", "Kimi личный")
	f, _ := os.OpenFile(path, os.O_APPEND|os.O_WRONLY, 0o600)
	_, _ = f.WriteString(`{"provider":"claude","session":"s-9","acc`)
	_ = f.Close()
	again := &Store{Path: path}
	if e, _ := again.Of("claude", "s-1"); e.Label != "Kimi личный" {
		t.Fatalf("label %q", e.Label)
	}
	if _, ok := again.Of("claude", "s-9"); ok {
		t.Fatal("a line cut short was read")
	}
	if err := again.Note("", "s-3", "a", "b"); err != nil {
		t.Fatal(err)
	}
}
