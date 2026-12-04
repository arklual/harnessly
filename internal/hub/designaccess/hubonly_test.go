package designaccess

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"regexp"
	"strings"
	"testing"

	"github.com/ly-solutions/harnessly/internal/hub/store"
)

func TestServeHubOnlyWithoutAdmittedMachine(t *testing.T) {
	f := newForeignRig(t)
	ctx := context.Background()
	f.grant(t, roleComment)

	// External user with no machines and no space of their own gets HasHubDesignAccess = true via personal grant.
	if !f.svc.HasHubDesignAccess(ctx, f.outU) {
		t.Fatal("external user with personal grant must have hub design access")
	}

	// Reading /access/design/plan via ServeHubOnly works without any admitted machine.
	req := httptest.NewRequest(http.MethodGet, "/api/platform/access/design/plan", nil)
	w := httptest.NewRecorder()
	if !f.svc.ServeHubOnly(w, req, f.outU) {
		t.Fatal("ServeHubOnly did not handle /access/design/plan")
	}
	if w.Code != http.StatusOK {
		t.Fatalf("/access/design/plan status=%d body=%s", w.Code, w.Body.String())
	}
	var view struct {
		Role string `json:"role"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &view); err != nil || view.Role != roleComment {
		t.Fatalf("unexpected view: err=%v role=%q body=%s", err, view.Role, w.Body.String())
	}

	// Reading /design/store-library?caps=designkey via ServeHubOnly lists the shared project.
	reqLib := httptest.NewRequest(http.MethodGet, "/api/platform/design/store-library?caps=designkey", nil)
	wLib := httptest.NewRecorder()
	if !f.svc.ServeHubOnly(wLib, reqLib, f.outU) {
		t.Fatal("ServeHubOnly did not handle /design/store-library")
	}
	if wLib.Code != http.StatusOK || !strings.Contains(wLib.Body.String(), `"plan"`) {
		t.Fatalf("/design/store-library status=%d body=%s", wLib.Code, wLib.Body.String())
	}
}

type shellView struct{ fakeView }

func (v shellView) Serve(w http.ResponseWriter, r *http.Request, spaceID, project string, rev int64, segs, allow []string, head bool) error {
	if len(segs) == 2 && segs[0] == "_app" && segs[1] == "index.html" {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		_, _ = w.Write([]byte(`<!doctype html><html><head></head><body></body></html>`))
		return nil
	}
	return v.fakeView.Serve(w, r, spaceID, project, rev, segs, allow, head)
}

var guestCfgRe = regexp.MustCompile(`<script id="guest-config" type="application/json">(.*?)</script>`)

func TestGuestShellIncludesAuthAndWorkspaceLinks(t *testing.T) {
	f := newForeignRig(t)
	f.svc.hubURL = "https://hub.example.test"
	f.svc.shareURL = "https://hub.example.test"
	f.svc.UseView(shellView{fakeView{head: 3}})
	f.grant(t, roleEdit)

	var shareTok string
	if err := f.svc.write(context.Background(), f.owner, func(tx *txn) error {
		var err error
		_, shareTok, err = tx.createShare("plan", f.ownerU.Email, shareInput{Rights: roleComment, TTL: ttl{none: true}, Version: "latest"})
		return err
	}); err != nil {
		t.Fatal(err)
	}

	// Anonymous shell carries workspaceUrl + signInUrl and no me.
	wAnon := httptest.NewRecorder()
	f.svc.Public().ServeHTTP(wAnon, httptest.NewRequest(http.MethodGet, "/s/"+shareTok+"/", nil))
	if wAnon.Code != http.StatusOK {
		t.Fatalf("anon guest shell status=%d body=%s", wAnon.Code, wAnon.Body.String())
	}
	m := guestCfgRe.FindStringSubmatch(wAnon.Body.String())
	if m == nil {
		t.Fatalf("missing guest-config in shell: %s", wAnon.Body.String())
	}
	var anonCfg map[string]any
	if err := json.Unmarshal([]byte(m[1]), &anonCfg); err != nil {
		t.Fatal(err)
	}
	if anonCfg["workspaceUrl"] != "https://hub.example.test/agents/designly/plan" {
		t.Fatalf("workspaceUrl=%v", anonCfg["workspaceUrl"])
	}
	if got, _ := anonCfg["signInUrl"].(string); !strings.HasPrefix(got, "https://hub.example.test/signin?next=") {
		t.Fatalf("signInUrl=%q", got)
	}
	if _, hasMe := anonCfg["me"]; hasMe {
		t.Fatalf("anonymous shell must not include me: %+v", anonCfg["me"])
	}

	// Signed-in shell carries me, and posting a comment with blank name uses hub identity automatically.
	signed := f.outU
	signed.Name = "Client Name"
	f.svc.who = func(r *http.Request) (store.User, bool) { return signed, true }

	wSigned := httptest.NewRecorder()
	f.svc.Public().ServeHTTP(wSigned, httptest.NewRequest(http.MethodGet, "/s/"+shareTok+"/", nil))
	if wSigned.Code != http.StatusOK {
		t.Fatalf("signed guest shell status=%d body=%s", wSigned.Code, wSigned.Body.String())
	}
	ms := guestCfgRe.FindStringSubmatch(wSigned.Body.String())
	if ms == nil {
		t.Fatalf("missing guest-config in signed shell")
	}
	var signedCfg struct {
		Me struct {
			Name  string `json:"name"`
			Email string `json:"email"`
		} `json:"me"`
	}
	if err := json.Unmarshal([]byte(ms[1]), &signedCfg); err != nil {
		t.Fatal(err)
	}
	if signedCfg.Me.Name != "Client Name" || signedCfg.Me.Email != normEmail(signed.Email) {
		t.Fatalf("unexpected me: %+v", signedCfg.Me)
	}

	req := httptest.NewRequest(http.MethodPost, "/s/"+shareTok+"/comments", strings.NewReader(`{"board":"Main.dc.html","guestId":"guest-12345678","name":"","text":"looks great"}`))
	w := httptest.NewRecorder()
	f.svc.serveGuest(w, req)
	if w.Code != http.StatusCreated {
		t.Fatalf("signed-in comment with empty name: status=%d body=%s", w.Code, w.Body.String())
	}
	var made struct {
		Name string `json:"name"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &made); err != nil || made.Name != "Client Name" {
		t.Fatalf("expected hub name 'Client Name', got %+v (err=%v)", made, err)
	}
}
