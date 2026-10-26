package handoff

import (
	"bytes"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

const (
	artifactSource = "tab-source_123"
	artifactTarget = "tab-target_456"
)

func writeTranscript(t *testing.T, root string, data []byte) string {
	t.Helper()
	path := filepath.Join(root, "source.jsonl")
	if err := os.WriteFile(path, data, 0o600); err != nil {
		t.Fatal(err)
	}
	return path
}

func newTestArtifactStore(t *testing.T, root string) *ArtifactStore {
	t.Helper()
	store, err := NewArtifactStore(root)
	if err != nil {
		t.Fatal(err)
	}
	return store
}

func TestArtifactSnapshotKeepsEveryCompleteRecordAndDropsOnlyTrailingPartial(t *testing.T) {
	root := t.TempDir()
	middle := bytes.Repeat([]byte("m"), 32*1024)
	want := append([]byte("{\"record\":\"early\"}\n"), middle...)
	want = append(want, '\n')
	want = append(want, []byte("{\"record\":\"final\"}\n")...)
	source := writeTranscript(t, root, append(append([]byte(nil), want...), []byte(`{"record":"still-writing"}`)...))
	store := newTestArtifactStore(t, root)

	artifact, err := store.Snapshot(artifactSource, source, artifactTarget)
	if err != nil {
		t.Fatal(err)
	}
	if artifact.ID == "" || artifact.Bytes != int64(len(want)) {
		t.Fatalf("artifact = %+v, want %d bytes", artifact, len(want))
	}
	path, size, err := store.Claim(artifactSource, artifact.ID, artifactTarget)
	if err != nil {
		t.Fatal(err)
	}
	got, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if size != int64(len(want)) || !bytes.Equal(got, want) {
		t.Fatalf("claimed %d bytes; content length %d, want %d", size, len(got), len(want))
	}
}

func TestArtifactSnapshotStreamsLargeSourceAndUsesPrivateAtomicFiles(t *testing.T) {
	root := t.TempDir()
	record := append(bytes.Repeat([]byte("x"), 64*1024), '\n')
	want := bytes.Repeat(record, 40)
	store := newTestArtifactStore(t, root)
	artifact, err := store.Snapshot(artifactSource, writeTranscript(t, root, want), artifactTarget)
	if err != nil {
		t.Fatal(err)
	}
	path, _, err := store.Claim(artifactSource, artifact.ID, artifactTarget)
	if err != nil {
		t.Fatal(err)
	}
	for _, path := range []string{filepath.Join(root, "v2", "handoffs"), filepath.Dir(path), path} {
		info, err := os.Stat(path)
		if err != nil {
			t.Fatal(err)
		}
		wantMode := os.FileMode(0o700)
		if !info.IsDir() {
			wantMode = 0o600
		}
		if got := info.Mode().Perm(); got != wantMode {
			t.Errorf("%s mode = %o, want %o", path, got, wantMode)
		}
	}
	err = filepath.Walk(filepath.Join(root, "v2", "handoffs"), func(path string, info os.FileInfo, err error) error {
		if err == nil && strings.Contains(info.Name(), ".tmp") {
			t.Errorf("temporary artifact left behind: %s", path)
		}
		return err
	})
	if err != nil {
		t.Fatal(err)
	}
}

func TestArtifactSnapshotRequiresACompleteRecord(t *testing.T) {
	root := t.TempDir()
	store := newTestArtifactStore(t, root)
	_, err := store.Snapshot(artifactSource, writeTranscript(t, root, []byte(`{"partial":true}`)), artifactTarget)
	if !errors.Is(err, ErrNoCompleteHistory) {
		t.Fatalf("Snapshot error = %v, want ErrNoCompleteHistory", err)
	}
}

func TestArtifactClaimIsBoundAndSingleUse(t *testing.T) {
	root := t.TempDir()
	store := newTestArtifactStore(t, root)
	artifact, err := store.Snapshot(artifactSource, writeTranscript(t, root, []byte("{}\n")), artifactTarget)
	if err != nil {
		t.Fatal(err)
	}
	bad := []struct{ source, id, target string }{
		{"tab-other_123", artifact.ID, artifactTarget},
		{artifactSource, artifact.ID, "tab-other_456"},
		{artifactSource, "../" + artifact.ID, artifactTarget},
		{artifactSource, "/tmp/claimed", artifactTarget},
	}
	for _, c := range bad {
		if _, _, err := store.Claim(c.source, c.id, c.target); err == nil {
			t.Errorf("Claim(%q, %q, %q) succeeded", c.source, c.id, c.target)
		}
	}
	if _, _, err := store.Claim(artifactSource, artifact.ID, artifactTarget); err != nil {
		t.Fatal(err)
	}
	if _, _, err := store.Claim(artifactSource, artifact.ID, artifactTarget); !errors.Is(err, ErrArtifactNotFound) {
		t.Fatalf("second claim error = %v, want ErrArtifactNotFound", err)
	}
}

func TestArtifactStoreRemovesStaleDraftsButKeepsClaimed(t *testing.T) {
	root := t.TempDir()
	store := newTestArtifactStore(t, root)
	first, err := store.Snapshot(artifactSource, writeTranscript(t, root, []byte("{\"one\":1}\n")), artifactTarget)
	if err != nil {
		t.Fatal(err)
	}
	claimed, _, err := store.Claim(artifactSource, first.ID, artifactTarget)
	if err != nil {
		t.Fatal(err)
	}
	second, err := store.Snapshot(artifactSource, writeTranscript(t, root, []byte("{\"two\":2}\n")), artifactTarget)
	if err != nil {
		t.Fatal(err)
	}
	draft := store.draftPath(artifactSource, second.ID, artifactTarget)
	old := time.Now().Add(-25 * time.Hour)
	if err := os.Chtimes(draft, old, old); err != nil {
		t.Fatal(err)
	}
	if _, err := NewArtifactStore(root); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(draft); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("stale draft still exists: %v", err)
	}
	if _, err := os.Stat(claimed); err != nil {
		t.Fatalf("claimed artifact was removed: %v", err)
	}
}
