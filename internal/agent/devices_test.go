package agent

import (
	"crypto/ed25519"
	"encoding/base64"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/ly-solutions/harnessly/internal/hubproto"
)

// The devices' routes sign the runtime's call with the machine's key, pass the hub's answer as it is, and say plainly
// when the hub does not reach the owner's devices (HRN-1900).
func TestDevicesRouteRelaysToTheHub(t *testing.T) {
	var gotPath, gotAuth string
	var gotBody hubproto.DevicesCall
	answer, code := `{"device":"dv_1","tool":"screenshot","result":{"path":"/tmp/x.png"}}`, http.StatusOK
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotPath, gotAuth = r.URL.Path, r.Header.Get("Authorization")
		raw, _ := io.ReadAll(r.Body)
		_ = json.Unmarshal(raw, &gotBody)
		w.WriteHeader(code)
		_, _ = w.Write([]byte(answer))
	}))
	defer srv.Close()
	a := testAgent(t)
	seed := base64.StdEncoding.EncodeToString(make([]byte, ed25519.SeedSize))
	a.hub = &hub{a: a, machine: &MachineFile{MachineID: "m1", DialURL: "ws" + strings.TrimPrefix(srv.URL, "http") + "/agent/v1", Ed25519: seed},
		policy: NewPolicyStore("", t.TempDir(), t.TempDir())}

	if rec := post(a, DevicesCallRoute, "", `{"tool":"screenshot"}`); rec.Code != http.StatusForbidden {
		t.Errorf("without the local token: %d", rec.Code)
	}
	if rec := post(a, DevicesCallRoute, "local-secret", `{}`); rec.Code != http.StatusBadRequest {
		t.Errorf("a call without a tool: %d", rec.Code)
	}
	rec := post(a, DevicesCallRoute, "local-secret", `{"device":"Mac","tool":"screenshot"}`)
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), "/tmp/x.png") {
		t.Fatalf("call: %d %s", rec.Code, rec.Body)
	}
	if gotPath != hubproto.DevicesCallPath || gotBody.Device != "Mac" || !strings.HasPrefix(gotAuth, "Harnessly-Ed25519 ") { // gitleaks:allow (a test value, not a secret)
		t.Errorf("the hub got %s %q %+v", gotPath, gotAuth, gotBody)
	}

	answer, code = `{"error":"grant_missing","message":"Снимок экрана не разрешён на этом устройстве"}`, http.StatusForbidden
	if rec := post(a, DevicesCallRoute, "local-secret", `{"tool":"screenshot"}`); rec.Code != http.StatusForbidden || !strings.Contains(rec.Body.String(), "grant_missing") {
		t.Errorf("the hub's refusal: %d %s", rec.Code, rec.Body)
	}
	answer, code = `{"error":"not_found","message":"Не найдено"}`, http.StatusNotFound
	if rec := post(a, DevicesListRoute, "local-secret", `{}`); rec.Code != http.StatusNotImplemented || !strings.Contains(rec.Body.String(), "devices_off") {
		t.Errorf("devices off: %d %s", rec.Code, rec.Body)
	}
	if gotPath != hubproto.DevicesListPath {
		t.Errorf("list went to %s", gotPath)
	}
}
