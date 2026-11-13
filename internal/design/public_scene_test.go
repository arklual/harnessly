package design

import (
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
)

// HRN-1262: the owner's player reads a video's scenes from the store with the scene's runtime and the motion kit.
func TestStoreSceneHasTheRuntimeOnlyWhenAsked(t *testing.T) {
	v := newVideoRig(t)
	file := pageFileOf(v.pages[0].File)
	writeFile(t, filepath.Join(v.root, "admin", ProjectDirname, file),
		`<!doctype html><html><head><script src="/__lib/motion/gsap.min.js"></script></head><body>`+videoBoardOne+`</body></html>`)
	a := &API{L: v.l}
	get := func(target string, segs ...string) *httptest.ResponseRecorder {
		w := httptest.NewRecorder()
		a.ServeSnapshot(w, httptest.NewRequest(http.MethodGet, target, nil), "admin", segs, "", nil)
		return w
	}

	scene := get("/f/x?rev=3&"+GuestSceneParam+"=1", file)
	if scene.Code != 200 {
		t.Fatalf("scene: %d %s", scene.Code, scene.Body.String())
	}
	body := scene.Body.String()
	if !strings.Contains(body, `src="__guest/video-runtime.js"`) {
		t.Fatalf("no scene runtime in %q", body[:min(len(body), 600)])
	}
	if strings.Contains(body, `"/__lib/motion/`) || !strings.Contains(body, `"__guest/motion/gsap.min.js"`) {
		t.Fatalf("the motion kit is not pointed beside the board script: %q", body[:min(len(body), 600)])
	}

	slide := get("/f/x", file).Body.String()
	if strings.Contains(slide, guestVideoRuntime) {
		t.Fatal("a guest's slide got the scene runtime")
	}

	rt := get("/x", PublicGuestDir, guestVideoRuntime)
	if rt.Code != 200 || strings.Contains(rt.Body.String(), "'/__lib/") {
		t.Fatalf("runtime: %d, still names the machine's paths", rt.Code)
	}
	if kit := get("/x", PublicGuestDir, guestMotionDir, "gsap.min.js"); kit.Code != 200 {
		t.Fatalf("motion kit: %d", kit.Code)
	}
}
