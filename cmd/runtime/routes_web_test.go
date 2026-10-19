package main

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

const testIndex = `<!doctype html><html><head><base href="/" /><meta name="api-base" content="" />` +
	`<meta name="platform-api" content="/api/platform" /></head><body></body></html>`

func webDir(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	_ = os.MkdirAll(filepath.Join(dir, "assets"), 0o755)
	_ = os.WriteFile(filepath.Join(dir, "index.html"), []byte(testIndex), 0o644)
	_ = os.WriteFile(filepath.Join(dir, "assets", "app-1a2b.js"), []byte("console.log(1)"), 0o644)
	_ = os.WriteFile(filepath.Join(dir, "logo.svg"), []byte("<svg/>"), 0o644)
	return dir
}

func serveWeb(c *webConfig, method, target string, header http.Header) *httptest.ResponseRecorder {
	r := httptest.NewRequest(method, target, nil)
	for k, v := range header {
		r.Header[k] = v
	}
	w := httptest.NewRecorder()
	if !c.matches(r) {
		w.Code = -1
		return w
	}
	c.handler()(w, r)
	return w
}

func TestWebPageStandalone(t *testing.T) {
	t.Setenv("RUNTIME_WEB_DIR", webDir(t))
	t.Setenv("RUNTIME_WEB", "")
	t.Setenv("RUNTIME_APP_BASE_PATH", "")
	c := webConfigFromEnv(true)
	if c == nil {
		t.Fatal("a standalone runtime with a page serves it")
	}
	if c.base != "/agents" || c.api != "/agents" {
		t.Fatalf("base %q api %q", c.base, c.api)
	}

	if w := serveWeb(c, "GET", "/", nil); w.Code != http.StatusFound || w.Header().Get("Location") != "/agents/" {
		t.Fatalf("/: %d %q", w.Code, w.Header().Get("Location"))
	}
	if w := serveWeb(c, "GET", "/agents", nil); w.Code != http.StatusFound {
		t.Fatalf("/agents: %d", w.Code)
	}
	for _, p := range []string{"/agents/", "/agents/w/ws-a", "/agents/index.html"} {
		w := serveWeb(c, "GET", p, nil)
		body := w.Body.String()
		if w.Code != 200 || !strings.HasPrefix(w.Header().Get("Content-Type"), "text/html") ||
			!strings.Contains(body, `<base href="/agents/" />`) || !strings.Contains(body, `<meta name="api-base" content="/agents" />`) ||
			!strings.Contains(body, `<meta name="platform-api" content="/api/platform" />`) {
			t.Fatalf("%s: %d %s", p, w.Code, body)
		}
		if w.Header().Get("Cache-Control") != "no-cache" {
			t.Fatalf("%s: the page is revalidated, got %q", p, w.Header().Get("Cache-Control"))
		}
	}
	if w := serveWeb(c, "GET", "/agents/assets/app-1a2b.js", nil); w.Code != 200 || w.Body.String() != "console.log(1)" ||
		!strings.Contains(w.Header().Get("Cache-Control"), "immutable") || !strings.Contains(w.Header().Get("Content-Type"), "javascript") {
		t.Fatalf("asset: %d %v", w.Code, w.Header())
	}
	if w := serveWeb(c, "HEAD", "/agents/logo.svg", nil); w.Code != 200 || w.Body.Len() != 0 || w.Header().Get("Content-Type") != "image/svg+xml" {
		t.Fatalf("head: %d %v", w.Code, w.Header())
	}
	if w := serveWeb(c, "GET", "/agents/missing.js", nil); w.Code != 404 || w.Body.String() != `{"error":"Not found"}` {
		t.Fatalf("a missing file: %d %s", w.Code, w.Body)
	}
	if w := serveWeb(c, "GET", "/agents/../../etc/passwd", nil); w.Code == 200 && !strings.Contains(w.Body.String(), "<base") {
		t.Fatalf("a path out of the page: %d %s", w.Code, w.Body)
	}

	// The API, sockets, other methods and paths outside the base are never the page's.
	for _, tc := range []struct {
		method, path string
		header       http.Header
	}{
		{"GET", "/api/health", nil},
		{"GET", "/agents/api/health", nil},
		{"GET", "/api", nil},
		{"POST", "/agents/", nil},
		{"GET", "/agents/", http.Header{"Upgrade": {"websocket"}}},
		{"GET", "/agentsx/", nil},
		{"GET", "/other", nil},
	} {
		if w := serveWeb(c, tc.method, tc.path, tc.header); w.Code != -1 {
			t.Fatalf("%s %s was taken by the page: %d", tc.method, tc.path, w.Code)
		}
	}
}

func TestWebPageBasePaths(t *testing.T) {
	dir := webDir(t)
	t.Setenv("RUNTIME_WEB_DIR", dir)
	t.Setenv("RUNTIME_WEB", "")

	t.Setenv("RUNTIME_APP_BASE_PATH", "/")
	c := webConfigFromEnv(true)
	if c.base != "" || c.api != "" {
		t.Fatalf("root: base %q api %q", c.base, c.api)
	}
	if w := serveWeb(c, "GET", "/", nil); w.Code != 200 || !strings.Contains(w.Body.String(), `<base href="/" />`) {
		t.Fatalf("root page: %d %s", w.Code, w.Body)
	}
	if w := serveWeb(c, "GET", "/api/x", nil); w.Code != -1 {
		t.Fatal("the API under a root page is not the page's")
	}

	t.Setenv("RUNTIME_APP_BASE_PATH", "ui/")
	c = webConfigFromEnv(true)
	if c.base != "/ui" || c.api != "" {
		t.Fatalf("ui: base %q api %q", c.base, c.api)
	}
	if w := serveWeb(c, "GET", "/ui/", nil); !strings.Contains(w.Body.String(), `<meta name="api-base" content="" />`) {
		t.Fatalf("ui page: %s", w.Body)
	}
}

func TestWebPageOnlyWhereAsked(t *testing.T) {
	t.Setenv("RUNTIME_WEB_DIR", webDir(t))
	t.Setenv("RUNTIME_WEB", "")
	if webConfigFromEnv(false) != nil {
		t.Fatal("in front of the previous runtime the pages are its own unless RUNTIME_WEB=on")
	}
	t.Setenv("RUNTIME_WEB", "on")
	if webConfigFromEnv(false) == nil {
		t.Fatal("RUNTIME_WEB=on serves the page in front of the previous runtime too")
	}
	t.Setenv("RUNTIME_WEB", "off")
	if webConfigFromEnv(true) != nil {
		t.Fatal("RUNTIME_WEB=off serves no page")
	}
	t.Setenv("RUNTIME_WEB", "")
	t.Setenv("RUNTIME_WEB_DIR", t.TempDir())
	if webConfigFromEnv(true) != nil {
		t.Fatal("a folder without index.html serves no page")
	}
}
