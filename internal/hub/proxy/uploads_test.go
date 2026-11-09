package proxy_test

import (
	"crypto/sha256"
	"encoding/hex"
	"strings"
	"testing"
)

// HRN-879: what a person attaches is put into the hub's store by its sha256 and named by the machine's upload id; the
// chat reads it from the hub, the machine on or off, and an upload the hub has not got is read from the machine.
func TestWorkspaceKeepsTheChatsUploadsInTheHub(t *testing.T) {
	w := setupWorkspace(t, fleetOn)
	png := []byte("\x89PNG\r\n\x1a\n-a picture-")
	sum := sha256.Sum256(png)
	sha := hex.EncodeToString(sum[:])
	q := "?machine=" + w.home
	base := "/agents/api/acme/uploads/"

	if r := w.owner.Do("PUT", base+"blobs/"+strings.Repeat("0", 64)+q, png); r.Code != 400 {
		t.Errorf("bytes under another hash: %s", r)
	}
	if r := w.owner.Do("PUT", base+"refs/up_AAAAAAAA"+q, map[string]any{"sha256": sha, "mime": "image/png", "name": "a.png", "size": len(png)}); r.Code != 400 {
		t.Errorf("a ref to a blob the hub has not got: %s", r)
	}
	if r := w.owner.Do("PUT", base+"blobs/"+sha+q, png); r.Code != 204 {
		t.Fatalf("put: %s", r)
	}
	if r := w.owner.Do("PUT", base+"refs/up_AAAAAAAA"+q, map[string]any{"sha256": sha, "mime": "image/png", "name": "a.png", "size": len(png)}); r.Code != 204 {
		t.Fatalf("ref: %s", r)
	}
	r := w.owner.Do("GET", base+"files/up_AAAAAAAA"+q, nil)
	if r.Code != 200 || string(r.Body) != string(png) || r.Header.Get("Content-Type") != "image/png" || !strings.Contains(r.Header.Get("Cache-Control"), "immutable") {
		t.Fatalf("the upload from the hub: %s %v", r, r.Header)
	}
	if !strings.HasPrefix(r.Header.Get("Content-Disposition"), "inline") || r.Header.Get("X-Content-Type-Options") != "nosniff" {
		t.Errorf("headers %v", r.Header)
	}
	// A page is never served as one: anything outside the known kinds is a download.
	if r := w.owner.Do("GET", base+"blobs/"+sha+q+"&type=text/html", nil); r.Code != 200 || r.Header.Get("Content-Type") != "application/octet-stream" || !strings.HasPrefix(r.Header.Get("Content-Disposition"), "attachment") {
		t.Errorf("as html: %s %v", r, r.Header)
	}
	// Not in the hub: the machine's own copy.
	if r := w.owner.Do("GET", base+"files/up_BBBBBBBB"+q, nil); r.Code != 307 || r.Header.Get("Location") != "/agents/api/v2/uploads/up_BBBBBBBB?machine="+w.home {
		t.Errorf("an upload the hub has not got: %s %v", r, r.Header)
	}
	// Somebody who may not open the machine reads nothing.
	stranger := w.s.SignIn("stranger@example.com")
	if r := stranger.Do("GET", base+"files/up_AAAAAAAA"+q, nil); r.Code == 200 {
		t.Errorf("a stranger reads the upload: %s", r)
	}
	if r := stranger.Do("PUT", base+"blobs/"+sha+q, png); r.Code == 204 {
		t.Errorf("a stranger writes into the machine's space: %s", r)
	}
	// The page is told to put uploads into the hub.
	if r := w.owner.Do("GET", "/agents/", nil, navigate...); !strings.Contains(string(r.Body), "&#34;centralUploads&#34;:true") {
		t.Errorf("the page is not told: %s", r.Body)
	}
}
