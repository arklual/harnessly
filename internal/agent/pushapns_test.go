package agent

import (
	"encoding/json"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/ly-solutions/harnessly/internal/hubproto"
)

// A notification for the iOS app goes to the machine's own hub as push.apns and comes back with Apple's status as the
// hub saw it; without the local token nothing leaves.
func TestAnAPNsPushGoesToTheHub(t *testing.T) {
	r := startHubAgent(t, rigOptions{})
	c := r.connect()
	a := r.agent
	waitFor(t, func() bool { return len(a.hub.hubLinks()) > 0 })
	token := "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90" // gitleaks:allow (a made-up APNs device token)
	body := `{"env":"production","token":"` + token + `","payload":{"aps":{"alert":{"title":"Готово"}},"tabId":"tab-1"},"collapseId":"t1","urgent":true}`

	if rec := post(a, "/push/apns", "wrong", body); rec.Code != 403 {
		t.Fatalf("without the token: %d %s", rec.Code, rec.Body)
	}

	done := make(chan *httptest.ResponseRecorder, 1)
	go func() { done <- post(a, "/push/apns", a.localToken, body) }()
	ev, _ := c.waitEvent(hubproto.EventPushAPNs, 0, 5*time.Second)
	if ev == nil {
		t.Fatal("no push.apns reached the hub")
	}
	var p hubproto.APNsPush
	if json.Unmarshal(mustJSON(ev), &p) != nil || p.RequestID == "" || p.Env != "production" || p.Token != token || !p.Urgent ||
		p.CollapseID != "t1" || !json.Valid(p.Payload) {
		t.Fatalf("push.apns: %v", ev)
	}
	c.mustCall(hubproto.OpPushAPNsResult, map[string]any{"requestId": p.RequestID, "status": 410, "error": "apns: Unregistered"})
	select {
	case rec := <-done:
		var res hubproto.APNsPushResult
		if rec.Code != 200 || json.Unmarshal(rec.Body.Bytes(), &res) != nil || res.Status != 410 {
			t.Fatalf("answer: %d %s", rec.Code, rec.Body)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("the push did not answer")
	}
}

// An observing hub does not own the machine: it is not asked, and the answer says there is no hub to send through.
func TestAnAPNsPushIsNotSentToAnObservingHub(t *testing.T) {
	r := startHubAgent(t, rigOptions{observe: true})
	c := r.connect()
	a := r.agent
	waitFor(t, func() bool { return len(a.hub.hubLinks()) > 0 })
	rec := post(a, "/push/apns", a.localToken, `{"env":"sandbox","token":"00","payload":{}}`)
	var res hubproto.APNsPushResult
	if rec.Code != 200 || json.Unmarshal(rec.Body.Bytes(), &res) != nil || res.Status != 501 {
		t.Fatalf("%d %s", rec.Code, rec.Body)
	}
	if ev, _ := c.waitEvent(hubproto.EventPushAPNs, 0, 300*time.Millisecond); ev != nil {
		t.Fatalf("the observing hub was asked: %v", ev)
	}
}
