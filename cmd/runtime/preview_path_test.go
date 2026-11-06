package main

import (
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
)

const testKey = "0123456789abcdef0123456789abcdef"

func TestSplitPreviewPath(t *testing.T) {
	t.Setenv("RUNTIME_APP_BASE_PATH", "/m/abc")
	k := "-" + testKey
	for path, want := range map[string]struct {
		slot int
		tail string
	}{
		"/m/abc/__pv/1" + k + "/x/y": {1, "/x/y"},
		"/m/abc/__pv/6" + k:          {6, "/"},
		"/m/abc/__pv/3" + k + "/":    {3, "/"},
		"/m/abc/__pv/3/x":            {-1, ""},
		"/m/abc/__pv/3-short/x":      {-1, ""},
		"/m/abc/__pv/9" + k + "/x":   {-1, ""},
		"/m/abc/__pv/12" + k + "/x":  {-1, ""},
		"/m/abc/api/state":           {0, ""},
		"/agents/__pv/1" + k + "/x":  {0, ""},
	} {
		slot, key, tail := splitPreviewPath(path)
		if slot != want.slot || tail != want.tail || slot > 0 && key != testKey {
			t.Errorf("%s: %d %q %q", path, slot, key, tail)
		}
	}
}

func TestModeAuto(t *testing.T) {
	https, _ := url.Parse("https://harnessly.example")
	plain, _ := url.Parse("http://127.0.0.1:8022")
	ports := &previewSlots{ports: []int{8023}, mode: "auto"}
	if ports.usesPath(plain) {
		t.Fatal("a plain http page with slot listeners keeps its ports")
	}
	if !ports.usesPath(https) {
		t.Fatal("an https page without public origins goes by path")
	}
	origins := &previewSlots{ports: []int{8023}, public: []string{"https://p1.example"}, mode: "auto"}
	if origins.usesPath(https) {
		t.Fatal("public origins win over the path")
	}
	if !pathOnlySlots().usesPath(plain) || !(&previewSlots{ports: []int{8023}, mode: "path"}).usesPath(plain) {
		t.Fatal("forced or listener-less slots go by path")
	}
	if (&previewSlots{ports: []int{8023}, mode: "ports"}).usesPath(https) {
		t.Fatal("forced ports stay ports")
	}
}

func TestPathSlotOrigin(t *testing.T) {
	t.Setenv("RUNTIME_APP_BASE_PATH", "/m/abc")
	s := pathOnlySlots()
	https, _ := url.Parse("https://harnessly.example")
	o, ok := s.slotOrigin(2, https)
	if !ok || !strings.HasPrefix(o, "https://harnessly.example/m/abc/__pv/2-") {
		t.Fatalf("origin: %q %v", o, ok)
	}
	if again, _ := s.slotOrigin(2, https); again == o {
		t.Fatal("every open has a key of its own")
	}
	if slot, _, _ := splitPreviewPath(prefixOf(o) + "/x"); slot != 2 {
		t.Fatalf("the slot origin's prefix routes back: %q", o)
	}
	if prefixOf("https://p1.example") != "" {
		t.Fatal("prefixOf")
	}
	lan, _ := url.Parse("http://10.0.0.5:8022")
	if _, ok := s.slotOrigin(1, lan); ok {
		t.Fatal("a plain http page off loopback cannot keep the slot's SameSite=None cookie")
	}
	loop, _ := url.Parse("http://localhost:8022")
	if _, ok := s.slotOrigin(1, loop); !ok {
		t.Fatal("loopback http keeps Secure cookies")
	}
}

func TestPathGuardRefusesOpaque(t *testing.T) {
	t.Setenv("RUNTIME_APP_BASE_PATH", "/agents")
	reached := false
	h := pathOnlySlots().mount(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { reached = true }))
	for name, headers := range map[string]map[string]string{
		"fetch from the opaque page":  {"Origin": "null", "Sec-Fetch-Site": "cross-site", "Sec-Fetch-Mode": "cors"},
		"socket from the opaque page": {"Origin": "null", "Upgrade": "websocket"},
		"image from another site":     {"Sec-Fetch-Site": "cross-site", "Sec-Fetch-Mode": "no-cors", "Sec-Fetch-Dest": "image"},
	} {
		reached = false
		r := httptest.NewRequest("GET", "https://h.example/agents/api/state", nil)
		for k, v := range headers {
			r.Header.Set(k, v)
		}
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if reached || w.Code != 403 {
			t.Errorf("%s: reached=%v code=%d", name, reached, w.Code)
		}
	}
	reached = false
	r := httptest.NewRequest("GET", "https://h.example/agents/", nil)
	r.Header.Set("Sec-Fetch-Site", "same-origin")
	h.ServeHTTP(httptest.NewRecorder(), r)
	if !reached {
		t.Fatal("the page's own request passes")
	}
	reached = false
	r = httptest.NewRequest("GET", "https://h.example/agents/", nil)
	r.Header.Set("Sec-Fetch-Site", "cross-site")
	r.Header.Set("Sec-Fetch-Mode", "navigate")
	r.Header.Set("Sec-Fetch-Dest", "document")
	h.ServeHTTP(httptest.NewRecorder(), r)
	if !reached {
		t.Fatal("following a link to the page passes")
	}
}

func TestPreviewReloadNavigation(t *testing.T) {
	t.Setenv("RUNTIME_APP_BASE_PATH", "/agents")
	reached := false
	h := pathOnlySlots().mount(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { reached = true }))
	r := httptest.NewRequest("GET", "https://h.example/dashboard?tab=2", nil)
	r.Header.Set("Sec-Fetch-Site", "cross-site")
	r.Header.Set("Sec-Fetch-Mode", "navigate")
	r.Header.Set("Sec-Fetch-Dest", "iframe")
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	body := w.Body.String()
	if reached || w.Code != 200 || !strings.Contains(body, `"hl-preview-reload"`) || !strings.Contains(body, `"/dashboard?tab=2"`) {
		t.Fatalf("reload page: %d %v %s", w.Code, reached, body)
	}
	if !strings.Contains(w.Header().Get("Content-Security-Policy"), "sandbox") {
		t.Fatal("the reload page runs sandboxed")
	}
}

func TestPathStripsOriginHeaders(t *testing.T) {
	h := http.Header{}
	for _, name := range []string{"Clear-Site-Data", "Strict-Transport-Security", "Access-Control-Allow-Origin", "Service-Worker-Allowed"} {
		h.Set(name, "x")
	}
	h.Set("Content-Type", "text/html")
	pathSlotHeaders(h)
	for _, name := range []string{"Clear-Site-Data", "Strict-Transport-Security", "Service-Worker-Allowed"} {
		if h.Get(name) != "" {
			t.Errorf("%s passed: a target would act on the page's origin", name)
		}
	}
	if h.Get("Access-Control-Allow-Origin") != "null" || h.Get("Content-Type") != "text/html" ||
		!strings.Contains(h.Get("Content-Security-Policy"), "sandbox allow-scripts") {
		t.Fatalf("headers: %v", h)
	}
}

func TestPathPreflightAnsweredHere(t *testing.T) {
	r := httptest.NewRequest("OPTIONS", "/api/x", nil)
	r.Header.Set("Origin", "null")
	r.Header.Set("Access-Control-Request-Method", "PUT")
	r.Header.Set("Access-Control-Request-Headers", "content-type, x-token")
	w := httptest.NewRecorder()
	if !pathPreflight(w, r) || w.Code != 204 {
		t.Fatalf("preflight: %d", w.Code)
	}
	h := w.Header()
	if h.Get("Access-Control-Allow-Origin") != "null" || h.Get("Access-Control-Allow-Credentials") != "true" ||
		h.Get("Access-Control-Allow-Methods") != "PUT" || h.Get("Access-Control-Allow-Headers") != "content-type, x-token" {
		t.Fatalf("headers: %v", h)
	}
	if pathPreflight(httptest.NewRecorder(), httptest.NewRequest("OPTIONS", "/x", nil)) {
		t.Fatal("a plain OPTIONS goes to the target")
	}
}

func TestPathEnterSetsScopedCookie(t *testing.T) {
	t.Setenv("RUNTIME_APP_BASE_PATH", "/agents")
	secret := []byte("0123456789abcdef0123456789abcdef")
	s := pathOnlySlots()
	ticket := &previewSession{sub: "u1", slot: 1, origin: "https://h.example/agents/__pv/1-" + testKey, app: "https://h.example",
		targetJSON: map[string]any{"kind": "port", "port": 5173}}
	w := httptest.NewRecorder()
	s.enterByPath(w, ticket, nil, "/app?x=1", secret)
	if w.Code != 302 || w.Header().Get("Location") != "/agents/__pv/1-"+testKey+"/app?x=1" {
		t.Fatalf("enter: %d %q", w.Code, w.Header().Get("Location"))
	}
	c := w.Header().Get("Set-Cookie")
	for _, part := range []string{"__Secure-hl_preview_pv1=", "Path=/agents/__pv/1-" + testKey + "/", "HttpOnly", "Secure", "SameSite=None"} {
		if !strings.Contains(c, part) {
			t.Errorf("cookie lacks %s: %s", part, c)
		}
	}
	if strings.Contains(c, "Partitioned") {
		t.Fatal("a partitioned cookie would not reach the opaque frame's loads")
	}
	if w.Header().Get("Clear-Site-Data") != "" {
		t.Fatal("a slot by path shares the page's origin: clearing its storage would clear the page's")
	}
	r := httptest.NewRequest("GET", "https://h.example/agents/__pv/1-"+testKey+"/x", nil)
	r.Header.Set("Cookie", strings.SplitN(c, ";", 2)[0])
	if sess := s.session(r, 1, secret, true); sess == nil || sess.origin != ticket.origin {
		t.Fatalf("the cookie reads back: %+v", sess)
	}
	if s.session(r, 2, secret, true) != nil {
		t.Fatal("another slot's cookie name")
	}
}
