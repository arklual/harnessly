package envsetup

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/ly-solutions/harnessly/internal/hubproto"
)

// projectFolder makes ~/ticksly/loki with the platform's .ticksly marker in it, and a list cloning into it.
func projectFolder(t *testing.T, cloneExit int, extra string) (*fixture, string, *int) {
	f := newFixture(t)
	dir := filepath.Join(f.home, "ticksly", "loki")
	if err := os.MkdirAll(filepath.Join(dir, ".ticksly", "empty"), 0o755); err != nil {
		t.Fatal(err)
	}
	if extra != "" {
		if err := os.WriteFile(filepath.Join(dir, extra), []byte("mine"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	clones := 0
	f.handle = func(c Cmd) reply {
		if c.Name != "git" {
			return reply{}
		}
		if contains(c.Args, "remote") {
			return reply{exit: 128} // not a repository
		}
		if c.Args[0] == "clone" {
			clones++
			if cloneExit != 0 {
				return reply{exit: cloneExit}
			}
			to := c.Args[len(c.Args)-1]
			_ = os.MkdirAll(filepath.Join(to, ".git"), 0o755)
			_ = os.WriteFile(filepath.Join(to, "README"), []byte("hi"), 0o644)
		}
		return reply{}
	}
	f.setList(hubproto.EnvItem{ItemID: "r1", Kind: "repo", Name: "loki", Source: json.RawMessage(`{"url":"https://gitlab.com/acme/loki.git","dir":"~/ticksly/loki"}`)})
	return f, dir, &clones
}

func names(t *testing.T, dir string) string {
	t.Helper()
	es, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	var out []string
	for _, e := range es {
		out = append(out, e.Name())
	}
	return strings.Join(out, ",")
}

func TestRepoClonesIntoAnEmptyProjectFolder(t *testing.T) {
	f, dir, _ := projectFolder(t, 0, "")
	f.r.Tick(context.Background())
	if s := f.step(f.onlyRun(), "r1"); s.Status != hubproto.EnvOK {
		t.Fatalf("%+v", s)
	}
	if got := names(t, dir); got != ".git,.ticksly,README" {
		t.Fatalf("folder: %s", got)
	}
	if got := names(t, filepath.Dir(dir)); got != "loki" {
		t.Fatalf("the temporary clone is left: %s", got)
	}
}

func TestProjectFolderWithAFileIsNotTouched(t *testing.T) {
	f, dir, clones := projectFolder(t, 0, "notes.txt")
	f.r.Tick(context.Background())
	if s := f.step(f.onlyRun(), "r1"); s.Status != hubproto.EnvError || !strings.Contains(s.Message, "уже есть, но это не клон") {
		t.Fatalf("%+v", s)
	}
	if *clones != 0 || names(t, dir) != ".ticksly,notes.txt" {
		t.Fatalf("clones %d, folder %s", *clones, names(t, dir))
	}
}

func TestFailedCloneLeavesTheFolderAsItWas(t *testing.T) {
	f, dir, _ := projectFolder(t, 128, "")
	f.r.Tick(context.Background())
	if s := f.step(f.onlyRun(), "r1"); s.Status != hubproto.EnvError || !strings.Contains(s.Message, "git clone не удался") {
		t.Fatalf("%+v", s)
	}
	if names(t, dir) != ".ticksly" || names(t, filepath.Dir(dir)) != "loki" {
		t.Fatalf("folder %s, parent %s", names(t, dir), names(t, filepath.Dir(dir)))
	}
}
