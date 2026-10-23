//go:build linux

package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"testing"
	"time"

	"github.com/ly-solutions/harnessly/internal/background"
	"github.com/ly-solutions/harnessly/internal/wire"
)

func TestTheWritersOfAnOutputFileEndAndOnlyThey(t *testing.T) {
	dir := t.TempDir()
	out, other := filepath.Join(dir, "b1.output"), filepath.Join(dir, "b2.output")
	start := func(file string) *exec.Cmd {
		f, err := os.Create(file)
		if err != nil {
			t.Fatal(err)
		}
		defer f.Close()
		c := exec.Command("sleep", "600")
		c.Stdout = f
		if err := c.Start(); err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { _ = c.Process.Kill(); _ = c.Wait() })
		return c
	}
	mine, theirs := start(out), start(other)
	reaped := make(chan struct{})
	go func() { _ = mine.Wait(); close(reaped) }()
	if err := endWriters(out, 3*time.Second); err != nil {
		t.Fatal(err)
	}
	select {
	case <-reaped:
	case <-time.After(3 * time.Second):
		t.Fatal("the process is still there")
	}
	if len(writersOf(other)) != 1 || theirs.ProcessState != nil {
		t.Fatal("another task's process was touched")
	}
	if err := endWriters(out, time.Second); err != errNoWriter {
		t.Fatalf("a task with no process: %v", err)
	}
	if err := endWriters("/etc/passwd", time.Second); err == nil {
		t.Fatal("a file that is no task output")
	}
}

func TestATranscriptsTasksBecomeWireTasks(t *testing.T) {
	dir := t.TempDir()
	tr := filepath.Join(dir, "proj", "s.jsonl")
	if err := os.MkdirAll(filepath.Dir(tr), 0o755); err != nil {
		t.Fatal(err)
	}
	outFile := filepath.Join(dir, "b1.output")
	if err := os.WriteFile(outFile, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	lines := `{"timestamp":"2026-10-22T10:00:00.000Z","message":{"content":[{"type":"tool_use","id":"u1","name":"Bash","input":{"command":"npm run dev","description":"dev server","run_in_background":true}}]}}
{"timestamp":"2026-10-22T10:00:01.000Z","message":{"content":[{"type":"tool_result","tool_use_id":"u1","content":"Command running in background with ID: b1. Output is being written to: ` + outFile + `"}]}}
{"timestamp":"2026-10-22T10:00:02.000Z","message":{"content":[{"type":"tool_use","id":"u2","name":"Task","input":{"description":"review the diff"}}]}}
{"timestamp":"2026-10-22T10:00:03.000Z","message":{"content":[{"type":"tool_result","tool_use_id":"u2","content":"Async agent launched successfully.\nagentId: a7"}]}}
`
	if err := os.WriteFile(tr, []byte(lines), 0o600); err != nil {
		t.Fatal(err)
	}
	b := v2Background{reader: &background.Reader{TempDir: dir, UID: os.Getuid(), Now: func() float64 { return float64(time.Now().UnixMilli()) }}}
	got := b.Tasks(wire.Conversation{ID: "tab-x", Provider: wire.ProviderClaude, TranscriptPath: tr}, "")
	if len(got) != 2 {
		t.Fatalf("%+v", got)
	}
	cmd, sub := got[0], got[1]
	if cmd.Kind != wire.BgCommand || cmd.ID != "b1" || cmd.Title != "dev server" || !cmd.Stoppable || cmd.OutputPath == nil || cmd.StartedAt == 0 ||
		cmd.Status != wire.BgStatusRunning || cmd.ConversationID != "tab-x" {
		t.Errorf("%+v", cmd)
	}
	if sub.Kind != wire.BgSubagent || sub.ID != "a7" || sub.Title != "review the diff" || sub.Stoppable {
		t.Errorf("%+v", sub)
	}
	for _, task := range got {
		if err := task.Validate(); err != nil {
			t.Errorf("%s: %v", task.ID, err)
		}
	}
	for label, want := range map[string]bool{"npm run dev": true, "vite --port 3000": true, "python -m http.server 8000": true, "go test ./...": false, "tail -f log": false} {
		if devServer.MatchString(label) != want {
			t.Errorf("%q: dev server %v", label, !want)
		}
	}
	if len(b.Tasks(wire.Conversation{Provider: wire.ProviderCodex, TranscriptPath: tr}, "")) != 0 {
		t.Error("a Codex conversation has no background tasks")
	}
}
