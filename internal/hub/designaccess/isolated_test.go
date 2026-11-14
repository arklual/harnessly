package designaccess

import (
	"net/http/httptest"
	"strings"
	"testing"
)

// A board served from the hub's snapshot is a sandbox of an opaque origin: its own support.js and styles are
// cross-origin to it, so the header must let them load (HRN-1386).
func TestIsolatedLetsTheSandboxLoadItsOwnFiles(t *testing.T) {
	rec := httptest.NewRecorder()
	w := isolated(rec)
	w.Header().Set("Content-Type", "text/javascript")
	w.WriteHeader(200)
	h := rec.Header()
	if got := h.Get("Cross-Origin-Resource-Policy"); got != "cross-origin" {
		t.Fatalf("Cross-Origin-Resource-Policy = %q, want cross-origin", got)
	}
	if csp := h.Get("Content-Security-Policy"); !strings.Contains(csp, "sandbox") || strings.Contains(csp, "allow-same-origin") {
		t.Fatalf("the sandbox must stay without allow-same-origin, got %q", csp)
	}
}
