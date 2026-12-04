package main

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/ly-solutions/harnessly/internal/gate"
)

func TestRetiredDesktopBrowserRouteStopsBeforeFallback(t *testing.T) {
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusBadGateway)
	}))
	defer upstream.Close()

	g, err := gate.New(gate.Config{DataDir: t.TempDir(), Upstream: strings.TrimPrefix(upstream.URL, "http://")}, retiredAgentBrowserDesktopRoute())
	if err != nil {
		t.Fatal(err)
	}
	handler := apiAlias("/custom", g)
	for _, prefix := range []string{"", "/agents", "/custom"} {
		t.Run(prefix+"/api", func(t *testing.T) {
			req := httptest.NewRequest("GET", "http://example.org"+prefix+"/api/agent-browser/desktop?device=mac1", nil)
			req.Header.Set("Origin", "http://example.org")
			req.Header.Set("Cookie", "session=ok")
			req.Header.Set("Connection", "Upgrade")
			req.Header.Set("Upgrade", "websocket")
			res := httptest.NewRecorder()
			handler.ServeHTTP(res, req)
			if res.Code != http.StatusGone {
				t.Fatalf("desktop WebSocket status = %d, want %d", res.Code, http.StatusGone)
			}
		})
	}
}
