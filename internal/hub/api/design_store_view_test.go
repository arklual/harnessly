package api_test

import (
	"bufio"
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"net/http"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/ly-solutions/harnessly/internal/design"
	"github.com/ly-solutions/harnessly/internal/filestore"
	"github.com/ly-solutions/harnessly/internal/hub/hubtest"
	"github.com/ly-solutions/harnessly/internal/hubproto"
)

// HRN-881: a project in the hub's store is read for a guest from the store, not from the author's machine. The author
// makes a live link and a pinned one while the machine is on; the machine goes off; both open, the live one follows
// the store's new revision, the pinned one stays where it was, the version and the events come from the hub, and the
// machine is asked nothing.
func TestDesignGuestLinksReadTheStoreWithTheMachineOff(t *testing.T) {
	s := hubtest.New(t, hubtest.Env("HUB_DESIGN_SHARE_URL", "http://"+shareHost))
	if s.Hub.Store == nil {
		t.Skip("the hub runs without a store")
	}
	owner := s.SignIn("owner@example.com")
	space, _ := owner.NewSpace("Studio")
	a, _ := designMachine(t, s, owner, space)
	created(a, "shop", "owner@example.com")
	s.Eventually("the project recorded", func() bool { r, ok := snapshotFor(a, "owner@example.com", "shop"); return ok && r == "owner" })

	ctx := context.Background()
	room, err := s.Hub.Store.DesignRoom(ctx, space)
	if err != nil {
		t.Fatal(err)
	}
	put := func(path, body string) int64 {
		t.Helper()
		sum := sha256.Sum256([]byte(body))
		sha := hex.EncodeToString(sum[:])
		if err := room.PutBlob(ctx, sha, bytes.NewReader([]byte(body))); err != nil {
			t.Fatal(err)
		}
		var base int64
		if cur, err := room.Current(ctx, path); err == nil && cur != nil {
			base = cur.Rev
		}
		e, conflict, err := room.Commit(ctx, filestore.CommitRequest{Path: path, Base: base, Sha: sha, Size: int64(len(body)), Author: "owner"}, "vm-owner")
		if err != nil || conflict {
			t.Fatalf("commit %s: %v %v", path, err, conflict)
		}
		return e.Rev
	}
	put("shop/artifact.json", `{"title":"Shop"}`)
	put("shop/project/Secret.dc.html", `<html><body>store secret</body></html>`)
	v1 := put("shop/project/Main.dc.html", `<html><body>store v1</body></html>`)

	base := "/m/" + a.MachineID + "/api/platform/design/access"
	link := func(body map[string]any) string {
		t.Helper()
		r := owner.Do("POST", base+"/shop/shares", body)
		if r.Code != 201 {
			t.Fatalf("create link: %s", r)
		}
		var l struct{ URL string }
		r.JSON(&l)
		return strings.TrimPrefix(l.URL, "http://"+shareHost)
	}
	live := link(map[string]any{"rights": "view", "pages": []string{"Main.dc.html"}})
	pinned := link(map[string]any{"rights": "view", "version": "pinned"})

	// The author's machine goes off.
	a.Close()
	s.Eventually("the machine offline", func() bool { return s.Hub.Registry.Get(a.MachineID) == nil })
	tokens := len(a.Calls(hubproto.OpDesignPublicToken))

	guest := s.Browser()
	open := func(p string) hubtest.Resp { t.Helper(); return guest.DoAt(s.URL, shareHost, "GET", p, nil) }
	if r := open(live + "/index.json"); r.Code != 200 || !strings.Contains(string(r.Body), "Main.dc.html") || strings.Contains(string(r.Body), "Secret.dc.html") {
		t.Fatalf("live index with the machine off: %s", r)
	}
	if r := open(live + "/f/Main.dc.html"); r.Code != 200 || !strings.Contains(string(r.Body), "store v1") {
		t.Fatalf("live page with the machine off: %s", r)
	}
	if r := open(live + "/f/Secret.dc.html"); r.Code == 200 {
		t.Fatalf("a page outside the live link: %s", r)
	}
	if r := open(pinned + "/f/Main.dc.html"); r.Code != 200 || !strings.Contains(string(r.Body), "store v1") {
		t.Fatalf("pinned page with the machine off: %s", r)
	}

	// The project changes in the store (a teammate's machine, the editor through the hub): the live link follows.
	v2 := put("shop/project/Main.dc.html", `<html><body>store v2</body></html>`)
	if r := open(live + "/f/Main.dc.html"); r.Code != 200 || !strings.Contains(string(r.Body), "store v2") {
		t.Fatalf("live page after a new revision: %s", r)
	}
	if r := open(pinned + "/f/Main.dc.html"); r.Code != 200 || !strings.Contains(string(r.Body), "store v1") {
		t.Fatalf("the pinned page moved: %s", r)
	}
	var ver struct {
		Version int64
		Rev     string
		Pinned  bool
	}
	open(live + "/version").JSON(&ver)
	if ver.Version != v2 || ver.Rev != design.StoreRevID(v2) || ver.Pinned {
		t.Fatalf("live version %+v, want %d", ver, v2)
	}
	open(pinned + "/version").JSON(&ver)
	if !ver.Pinned || ver.Version < v1 || ver.Version >= v2 {
		t.Fatalf("pinned version %+v, want between %d and %d", ver, v1, v2)
	}

	// The live link's events: the revision now, then the next one as it lands.
	req, _ := http.NewRequest("GET", s.URL+live+"/events", nil)
	req.Host = shareHost
	ectx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	res, err := http.DefaultClient.Do(req.WithContext(ectx))
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	if res.StatusCode != 200 || !strings.HasPrefix(res.Header.Get("Content-Type"), "text/event-stream") {
		t.Fatalf("events: %d %v", res.StatusCode, res.Header)
	}
	lines := bufio.NewScanner(res.Body)
	next := func() string {
		for lines.Scan() {
			if v, ok := strings.CutPrefix(lines.Text(), "data: "); ok {
				return v
			}
		}
		return ""
	}
	if got := next(); got != itoa(v2) {
		t.Fatalf("first event %q, want %d", got, v2)
	}
	v3 := put("shop/project/Main.dc.html", `<html><body>store v3</body></html>`)
	if got := next(); got != itoa(v3) {
		t.Fatalf("next event %q, want %d", got, v3)
	}
	if r := open(pinned + "/events"); r.Code != 204 {
		t.Fatalf("a pinned link's events: %s", r)
	}

	if n := len(a.Calls(hubproto.OpDesignPublicToken)); n != tokens {
		t.Fatalf("the author's machine was asked %d times while a guest read the store", n-tokens)
	}
}

func itoa(n int64) string { return strconv.FormatInt(n, 10) }
