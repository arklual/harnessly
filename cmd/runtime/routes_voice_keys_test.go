package main

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestVoiceKeysAreKeptLikeTheVendorsKeys(t *testing.T) {
	dir := t.TempDir()
	routes := voiceKeysRoutes(deps{DataDir: dir, SessionOK: func(r *http.Request) bool { return r.Header.Get("X-Test") == "in" }}, nil)
	call := func(method, path, body string, in bool) (int, string) {
		w := httptest.NewRecorder()
		r := httptest.NewRequest(method, platformAPI+path, strings.NewReader(body))
		if in {
			r.Header.Set("X-Test", "in")
		}
		if !routes[0].Match(r) {
			t.Fatalf("no match: %s", path)
		}
		routes[0].Handler.ServeHTTP(w, r)
		return w.Code, w.Body.String()
	}
	if c, _ := call(http.MethodGet, "/voice/keys", "", false); c != http.StatusUnauthorized {
		t.Fatalf("no session: %d", c)
	}
	key := "sk-proj-" + strings.Repeat("k", 16) + "WXYZ" // built at run time: no provider-shaped literal in the tree
	if c, body := call(http.MethodPut, "/voice/keys/openai", `{"key":"`+key+`"}`, true); c != http.StatusOK ||
		!strings.Contains(body, "…WXYZ") || strings.Contains(body, key) {
		t.Fatalf("put: %d %s", c, body)
	}
	file := filepath.Join(dir, "providers", "openai.key")
	if st, err := os.Stat(file); err != nil || st.Mode().Perm() != 0o600 {
		t.Fatalf("key file: %v %v", st, err)
	}
	if got, folder, err := voiceCredentials(dir)("openai"); err != nil || got != key || folder != "" {
		t.Fatalf("credentials: %v", err)
	}
	if _, _, err := voiceCredentials(dir)("yandex"); err == nil {
		t.Fatal("yandex has no key yet")
	}
	if c, _ := call(http.MethodPut, "/voice/keys/yandex-folder", `{"key":"`+strings.Repeat("f", 12)+`"}`, true); c != http.StatusOK {
		t.Fatalf("folder: %d", c)
	}
	if c, _ := call(http.MethodPut, "/voice/keys/yandex", `{"key":"short"}`, true); c != http.StatusBadRequest {
		t.Fatalf("short key: %d", c)
	}
	if c, _ := call(http.MethodPut, "/voice/keys/kimi", `{"key":"`+key+`"}`, true); c != http.StatusNotFound {
		t.Fatalf("a vendor's key is not here: %d", c)
	}
	if c, body := call(http.MethodDelete, "/voice/keys/openai", "", true); c != http.StatusOK || strings.Contains(body, `"configured":true,"tail":"…WXYZ"`) {
		t.Fatalf("delete: %d %s", c, body)
	}
	if _, _, err := voiceCredentials(dir)("openai"); err == nil {
		t.Fatal("the key is gone")
	}
}
