package imagegen

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// fakeCodex writes a script that acts as `codex exec --json`: it names a thread and drops pictures into the thread's
// folder one after another, as the real image tool does.
func fakeCodex(t *testing.T, home string, pictures int, say string) string {
	t.Helper()
	bin := filepath.Join(t.TempDir(), "codex")
	script := "#!/bin/sh\nd=\"" + home + "/generated_images/th1\"\nmkdir -p \"$d\"\necho '{\"type\":\"thread.started\",\"thread_id\":\"th1\"}'\n"
	for i := 0; i < pictures; i++ {
		script += "printf 'png' > \"$d/exec-" + string(rune('a'+i)) + ".png\"\nsleep 0.5\n"
	}
	script += "echo '{\"type\":\"item.completed\",\"item\":{\"type\":\"agent_message\",\"text\":\"" + say + "\"}}'\n"
	if err := os.WriteFile(bin, []byte(script), 0o755); err != nil {
		t.Fatal(err)
	}
	return bin
}

func TestJobCollectsPicturesAsTheyAreDrawn(t *testing.T) {
	home := t.TempDir()
	var seen []int
	s := &Service{Dir: t.TempDir(), CodexHome: home, Binary: fakeCodex(t, home, 2, "done"),
		Changed: func(sn Snapshot) { seen = append(seen, len(sn.Images)) }}
	copyTo := filepath.Join(t.TempDir(), "out")
	snap, err := s.Start(Request{Prompt: "a cat", Count: 2, CopyTo: copyTo, Name: "cat pic", SaveOK: func(string) bool { return true }})
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	fin, _ := s.Wait(ctx, snap.ID)
	if fin.State != Done || len(fin.Images) != 2 || fin.Error != "" {
		t.Fatalf("job = %+v", fin)
	}
	if _, err := os.Stat(filepath.Join(copyTo, "cat-pic-2.png")); err != nil {
		t.Fatalf("copy missing: %v", err)
	}
	if fin.Images[1].Copy == "" {
		t.Fatal("copy not reported")
	}
	if len(s.List("", "")) != 1 {
		t.Fatal("job not listed")
	}
	if !strings.Contains(Report(fin), "2. "+fin.Images[1].Copy) {
		t.Fatalf("report = %s", Report(fin))
	}
}

func TestJobWithNoPictureFailsWithWhatCodexSaid(t *testing.T) {
	home := t.TempDir()
	s := &Service{Dir: t.TempDir(), CodexHome: home, Binary: fakeCodex(t, home, 0, "usage limit reached")}
	snap, _ := s.Start(Request{Prompt: "a cat"})
	fin, _ := s.Wait(context.Background(), snap.ID)
	if fin.State != Failed || !strings.Contains(fin.Error, "usage limit reached") {
		t.Fatalf("job = %+v", fin)
	}
}

func TestShortJobIsDoneWithANote(t *testing.T) {
	home := t.TempDir()
	s := &Service{Dir: t.TempDir(), CodexHome: home, Binary: fakeCodex(t, home, 1, "one")}
	snap, _ := s.Start(Request{Prompt: "a cat", Count: 3})
	fin, _ := s.Wait(context.Background(), snap.ID)
	if fin.State != Done || len(fin.Images) != 1 || !strings.Contains(fin.Error, "only 1 of 3") {
		t.Fatalf("job = %+v", fin)
	}
}

func TestNormalize(t *testing.T) {
	if _, err := Normalize(Request{Prompt: " "}); err == nil {
		t.Fatal("empty prompt accepted")
	}
	if _, err := Normalize(Request{Prompt: "x", Count: 9}); err == nil {
		t.Fatal("too many accepted")
	}
	if _, err := Normalize(Request{Prompt: "x", Shape: "round"}); err == nil {
		t.Fatal("bad shape accepted")
	}
	r, _ := Normalize(Request{Prompt: "x", Name: "Мой кот.png"})
	if r.Count != 1 || r.Name != "png" {
		t.Fatalf("normalized = %+v", r)
	}
	if !strings.Contains(Brief(Request{Prompt: "x", Count: 3, Shape: Landscape}), "exactly 3 pictures") {
		t.Fatal("brief misses the count")
	}
}
