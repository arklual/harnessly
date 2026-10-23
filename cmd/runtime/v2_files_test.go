package main

import (
	"bytes"
	"context"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"testing"

	"github.com/ly-solutions/harnessly/internal/convo"
	"github.com/ly-solutions/harnessly/internal/wire"
)

// The folder of a conversation: listed folders first, files read as text, and whatever leaves the folder, is not text or
// is too large refused with the wire's code.
func TestV2Files(t *testing.T) {
	cwd, outside := t.TempDir(), t.TempDir()
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	must(os.MkdirAll(filepath.Join(cwd, "src", "ui"), 0o755))
	must(os.WriteFile(filepath.Join(cwd, "README.md"), []byte("# hi\n"), 0o644))
	must(os.WriteFile(filepath.Join(cwd, "src", "main.go"), []byte("package main\n"), 0o644))
	must(os.WriteFile(filepath.Join(cwd, "blob.bin"), []byte{0, 1, 2}, 0o644))
	must(os.WriteFile(filepath.Join(cwd, "big.txt"), bytes.Repeat([]byte("a"), 1_000_001), 0o644))
	must(os.WriteFile(filepath.Join(outside, "secret"), []byte("s"), 0o644))
	must(os.Symlink(outside, filepath.Join(cwd, "escape")))
	must(os.Symlink(filepath.Join(outside, "secret"), filepath.Join(cwd, "leak")))
	f := &v2Files{record: func(id string) (wire.Conversation, bool) {
		switch id {
		case "tab-ok":
			return wire.Conversation{ID: id, Cwd: cwd}, true
		case "tab-nocwd":
			return wire.Conversation{ID: id}, true
		}
		return wire.Conversation{}, false
	}}
	ctx := context.Background()

	root, err := f.Dir(ctx, "tab-ok", "")
	if err != nil || root.Path != "" || root.Truncated || root.Validate() != nil {
		t.Fatalf("%+v %v", root, err)
	}
	var names []string
	for _, e := range root.Entries {
		names = append(names, string(e.Kind)+":"+e.Path)
	}
	// Folders first, then by name (without regard to case); the links are not listed.
	if want := []string{"directory:src", "file:big.txt", "file:blob.bin", "file:README.md"}; !slices.Equal(names, want) {
		t.Fatalf("%v", names)
	}
	sub, err := f.Dir(ctx, "tab-ok", "src")
	if err != nil || len(sub.Entries) != 2 || sub.Entries[0].Path != "src/ui" || sub.Entries[1].Path != "src/main.go" || sub.Path != "src" {
		t.Fatalf("%+v %v", sub, err)
	}
	file, err := f.File(ctx, "tab-ok", "src/main.go")
	if err != nil || file != (wire.FileContent{Path: "src/main.go", Content: "package main\n", Bytes: 13}) {
		t.Fatalf("%+v %v", file, err)
	}

	code := func(err error) wire.RefuseCode {
		var fe *wire.FileError
		if !errors.As(err, &fe) {
			return wire.RefuseCode(err.Error())
		}
		return fe.Code
	}
	for path, want := range map[string]wire.RefuseCode{
		"../x": wire.RefuseForbidden, "/etc/passwd": wire.RefuseForbidden, "escape/secret": wire.RefuseForbidden,
		"leak": wire.RefuseForbidden, "nope.txt": wire.RefuseNotFound, "blob.bin": wire.RefuseUnsupported,
		"big.txt": wire.RefuseUnsupported, "src": wire.RefuseUnsupported,
	} {
		if _, err := f.File(ctx, "tab-ok", path); err == nil || code(err) != want {
			t.Errorf("file %q: %v, want %s", path, err, want)
		}
	}
	for path, want := range map[string]wire.RefuseCode{"../x": wire.RefuseForbidden, "escape": wire.RefuseForbidden, "nope": wire.RefuseNotFound, "README.md": wire.RefuseNotFound} {
		if _, err := f.Dir(ctx, "tab-ok", path); err == nil || code(err) != want {
			t.Errorf("dir %q: %v, want %s", path, err, want)
		}
	}
	if _, err := f.Dir(ctx, "tab-none", ""); !errors.Is(err, convo.ErrNotFound) {
		t.Errorf("unknown: %v", err)
	}
	if _, err := f.Dir(ctx, "tab-nocwd", ""); err == nil || code(err) != wire.RefuseNotFound {
		t.Errorf("no folder: %v", err)
	}
}
