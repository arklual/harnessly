package main

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/ly-solutions/harnessly/internal/files"
	"github.com/ly-solutions/harnessly/internal/wire"
)

// «Машина» in «Файлы» (HRN-679): "/" lists the workspace's places, a folder in them lists with absolute paths and
// without its secrets; a folder outside them, or a secret folder, is refused.
func TestV2FilesMachineDir(t *testing.T) {
	place, _ := filepath.EvalSymlinks(t.TempDir())
	outside, _ := filepath.EvalSymlinks(t.TempDir())
	for _, d := range []string{"proj/src", ".ssh"} {
		if err := os.MkdirAll(filepath.Join(place, d), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	for _, p := range []string{"proj/a.txt", "proj/.env", "proj/key.pem"} {
		if err := os.WriteFile(filepath.Join(place, p), []byte("x"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	f := &v2Files{
		record: func(id string) (wire.Conversation, bool) { return wire.Conversation{ID: id, Cwd: place}, true },
		access: files.NewAccess([]string{place}, nil),
	}
	ctx := context.Background()
	roots, err := f.Dir(ctx, "c", "/")
	if err != nil || len(roots.Entries) != 1 || roots.Entries[0].Path != place {
		t.Fatalf("places = %+v, %v", roots, err)
	}
	got, err := f.Dir(ctx, "c", filepath.Join(place, "proj"))
	if err != nil {
		t.Fatal(err)
	}
	var names []string
	for _, e := range got.Entries {
		names = append(names, e.Name)
		if !strings.HasPrefix(e.Path, place+"/proj/") {
			t.Errorf("path %q is not absolute in the folder", e.Path)
		}
	}
	if got.Root != place {
		t.Errorf("root = %q, want %q", got.Root, place)
	}
	if strings.Join(names, ",") != "src,a.txt" {
		t.Errorf("entries = %v", names)
	}
	for _, dir := range []string{outside, filepath.Join(place, ".ssh"), place + "/proj/../proj"} {
		if _, err := f.Dir(ctx, "c", dir); err == nil {
			t.Errorf("%s listed", dir)
		}
	}
}
