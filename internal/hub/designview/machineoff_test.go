package designview

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

// HRN-1799: a site is made of the project at a revision of the store by the runtime's own publishing code.
func TestPublishFilesFromTheStore(t *testing.T) {
	room := newMemRoom()
	at := room.commit(map[string]string{
		"artifact.json":        `{"title":"Лендинг"}`,
		"project/home.dc.html": "<html><body>home</body></html>",
	})
	v := New(Options{Rooms: func(context.Context, string) (Room, error) { return room, nil }, Dir: t.TempDir(), Poll: time.Millisecond})
	title, files, err := v.PublishFiles(context.Background(), "s1", "land", at, nil)
	if err != nil {
		t.Fatal(err)
	}
	if title == "" || len(files) == 0 {
		t.Fatalf("site: %q %d files", title, len(files))
	}
	html := false
	for _, f := range files {
		if strings.HasSuffix(f.Path, ".html") && strings.Contains(string(f.Data), "home") {
			html = true
		}
	}
	if !html {
		t.Fatalf("no page of the board among %d files", len(files))
	}
}

// HRN-1799: the reads of kits are answered from the space's kits collection, by the runtime's own handlers.
func TestServeKitsFromTheStore(t *testing.T) {
	kits := newMemRoom()
	kits.commit(map[string]string{"brand/kit.json": `{"name":"Бренд"}`})
	v := New(Options{
		Rooms: func(context.Context, string) (Room, error) { return newMemRoom(), nil },
		Kits:  func(context.Context, string) (Room, error) { return kits, nil },
		Dir:   t.TempDir(), Poll: time.Millisecond,
	})
	w := httptest.NewRecorder()
	r := httptest.NewRequest(http.MethodGet, "/api/platform/design/kits/state?kit=brand", nil)
	if err := v.ServeKits(w, r, "s1", []string{"brand", "../bad"}, "kits/state"); err != nil {
		t.Fatal(err)
	}
	if w.Code >= http.StatusInternalServerError || w.Body.Len() == 0 {
		t.Fatalf("kits/state: %d %s", w.Code, w.Body.String())
	}
	if err := v.ServeKits(httptest.NewRecorder(), r, "s1", nil, "kit/unknown"); err != ErrMissing {
		t.Fatalf("an unknown route: %v", err)
	}
}
