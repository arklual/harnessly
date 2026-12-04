package proxy

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/ly-solutions/harnessly/internal/hub/store"
)

func TestRetiredDesktopBrowserRouteStopsBeforeForwarding(t *testing.T) {
	const machine = "machine1"
	proxy := &Service{} // A retired route must be handled without a live machine or a grant.
	for _, prefix := range []string{"/m/" + machine, "/m/" + machine + "/agents", "/agents"} {
		t.Run(prefix, func(t *testing.T) {
			r := httptest.NewRequest("GET", "http://example.org"+prefix+"/api/agent-browser/desktop?device=mac1", nil)
			r.Header.Set("Connection", "Upgrade")
			r.Header.Set("Upgrade", "websocket")
			w := httptest.NewRecorder()
			proxy.forward(w, r, store.User{}, store.Machine{ID: machine})
			if w.Code != http.StatusGone {
				t.Fatalf("desktop WebSocket status = %d, want %d", w.Code, http.StatusGone)
			}
		})
	}
}
