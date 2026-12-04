package designaccess

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/ly-solutions/harnessly/internal/hub/store"
)

// HRN-1917: a comment the hub passes to the machine (a project its store has not got) rings the owner as one it saves
// does; a deck's comment is told as one on a presentation, and the author never hears of their own.
func TestForwardedCommentRingsTheOwner(t *testing.T) {
	r, _, _ := offRig(t)
	type ring struct{ to, key, title string }
	rung := make(chan ring, 4)
	r.svc.bell = func(_ context.Context, _, to, key, title, _, _ string) { rung <- ring{to, key, title} }
	r.svc.UseForward(func(w http.ResponseWriter, _ *http.Request, _ store.User, _ store.Machine) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"id":"c9","page":"p1","text":"Поменяй заголовок","by":{"name":"Мэйт","email":"` + r.mateU.Email + `"}}`))
	})
	req := httptest.NewRequest("POST", "/m/"+r.owner.ID+"/api/platform/design/deck/comments",
		strings.NewReader(`{"artifact":"loose","page":"p1","x":1,"y":2,"text":"Поменяй заголовок"}`))
	w := httptest.NewRecorder()
	if !r.svc.ServeMachine(w, req, r.mateU, r.owner) {
		t.Fatal("the comment went past the hub")
	}
	if w.Code != http.StatusOK || !strings.Contains(w.Body.String(), `"c9"`) {
		t.Fatalf("answer: %d %s", w.Code, w.Body.String())
	}
	select {
	case got := <-rung:
		if got.to != strings.ToLower(r.ownerU.Email) || got.key != "comment:loose:c9" || got.title != "Новый комментарий к презентации" {
			t.Fatalf("rung %+v", got)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("nobody heard of the comment")
	}
	select {
	case got := <-rung:
		t.Fatalf("rung twice: %+v", got)
	case <-time.After(200 * time.Millisecond):
	}
}
