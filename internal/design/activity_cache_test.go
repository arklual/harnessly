package design

import (
	"fmt"
	"os"
	"path/filepath"
	"testing"
)

// A machine with more agent chats than the cache's floor still reads each transcript once: a second pass in the
// same order finds every index instead of evicting the one it needs next.
func TestTouchedKeepsAnIndexPerChatBeyondTheFloor(t *testing.T) {
	base := t.TempDir()
	claude := filepath.Join(base, "claude")
	if err := os.MkdirAll(claude, 0o755); err != nil {
		t.Fatal(err)
	}
	lib := New(Config{LibraryDir: filepath.Join(base, "lib"), ClaudeProjects: claude})
	n := maxSourceIndexes*2 + 7
	chats := make([]Chat, 0, n)
	for i := range n {
		p := filepath.Join(claude, fmt.Sprintf("c%03d.jsonl", i))
		if err := os.WriteFile(p, []byte(toolUse(t, "Bash", map[string]any{"command": "ls /srv/x"})+"\n"), 0o644); err != nil {
			t.Fatal(err)
		}
		chats = append(chats, Chat{TabID: fmt.Sprintf("t%d", i), PanelType: "claude-code", Transcript: p})
	}
	lib.scanTouched(map[string]bool{}, chats)
	first := map[string]*sourceIndex{}
	for k, v := range lib.sources.indexes {
		first[k] = v
	}
	if len(first) != n {
		t.Fatalf("indexes after one pass = %d, want %d", len(first), n)
	}
	lib.scanTouched(map[string]bool{}, chats)
	for _, c := range chats {
		if lib.sources.indexes[c.Transcript] != first[c.Transcript] {
			t.Fatalf("%s was read again from the start", c.Transcript)
		}
	}
}
