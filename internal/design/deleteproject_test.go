package design

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestDeleteProjectMovesItToTrash(t *testing.T) {
	root := t.TempDir()
	makeProject(t, root, "mine", "Mine", "")
	makeProject(t, root, "theirs", "Theirs", otherV1)
	l := accessLibrary(t, root)
	var events []string
	l.emitFn = func(kind, project string) { events = append(events, kind+" "+project) }
	if err := l.SetAccess(snapshot(map[string]Grant{"theirs": {Role: "view"}}, map[string]string{"mine": "none", "theirs": "none"})); err != nil {
		t.Fatal(err)
	}
	a := pagesAPI(l)
	del := func(id string) int {
		r := httptest.NewRequest(http.MethodPost, "/delete", strings.NewReader(`{"project":"`+id+`"}`))
		r.Header.Set("Content-Type", "application/json")
		return a.DeleteProject(r).Status
	}
	if c := del("nothing"); c != 404 {
		t.Errorf("missing: %d", c)
	}
	if c := del("theirs"); c != 403 {
		t.Errorf("viewer: %d", c)
	}
	if len(events) != 0 {
		t.Fatalf("events on refusals: %v", events)
	}
	if c := del("mine"); c != 200 {
		t.Fatalf("owner: %d", c)
	}
	if _, err := os.Stat(filepath.Join(root, "mine")); !os.IsNotExist(err) {
		t.Fatalf("folder still there: %v", err)
	}
	kept, _ := filepath.Glob(filepath.Join(root, ".trash", "mine-*"))
	if len(kept) != 1 {
		t.Fatalf("trash: %v", kept)
	}
	if len(events) != 1 || events[0] != "design.deleted mine" {
		t.Fatalf("events: %v", events)
	}
	if c := del("mine"); c != 404 {
		t.Errorf("twice: %d", c)
	}
}
