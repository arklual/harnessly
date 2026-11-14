package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"testing"
	"time"

	"github.com/ly-solutions/harnessly/internal/design"
)

// HRN-1420: a runtime with no hub answers ⌘K from its own embedded index: a project made after the first build is found
// by the next question, with nothing read from the library at the time of the question beyond what changed.
func TestSearchWithoutHubUsesTheEmbeddedIndex(t *testing.T) {
	lib := design.New(design.Config{LibraryDir: t.TempDir(), DataDir: t.TempDir(), Texts: design.Texts{Tag: "test-design", CLI: "acme"}})
	t.Cleanup(lib.StopWatching)
	s := newRuntimeSearch(t.TempDir(), lib)
	if s == nil {
		t.Fatal("no index")
	}
	routes := s.routes(http.NotFoundHandler())
	ask := func(q string) []map[string]any {
		req := httptest.NewRequest(http.MethodGet, platformAPI+"/search?q="+url.QueryEscape(q), nil)
		if !routes[0].Match(req) {
			t.Fatal("GET /search is not matched")
		}
		rec := httptest.NewRecorder()
		routes[0].Handler.ServeHTTP(rec, req)
		var out struct{ Hits []map[string]any }
		if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
			t.Fatalf("%v: %s", err, rec.Body)
		}
		return out.Hits
	}
	if len(ask("лендинг")) != 0 {
		t.Fatal("found something in an empty library")
	}
	if _, err := lib.CreateProject("Лендинг кофейни"); err != nil {
		t.Fatal(err)
	}
	var hits []map[string]any
	for i := 0; i < 20 && len(hits) == 0; i++ {
		hits = ask("лендинг")
		time.Sleep(100 * time.Millisecond)
	}
	if len(hits) != 1 || hits[0]["kind"] != "design" {
		t.Fatalf("hits: %v", hits)
	}
}
