package push

import (
	"context"
	"encoding/json"
	"testing"

	"github.com/ly-solutions/harnessly/internal/apns"
)

type fakeAPNs struct {
	got    []apns.Request
	status int
}

func (f *fakeAPNs) SendAPNs(_ context.Context, req apns.Request) (int, error) {
	f.got = append(f.got, req)
	return f.status, nil
}

const iosToken = "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90" // gitleaks:allow (a made-up APNs device token)

// The notification of a finished turn reaches the iOS app as an alert in the conversation's thread with where a tap
// leads (the chat's tab); the buttons' token is not sent.
func TestAPNsPayloadLeadsToTheChat(t *testing.T) {
	b := APNsPayload(Message{Kind: "done", Title: "Агент закончил", Body: "Готово", ConversationTitle: "Сборка iOS", TabID: "tab-7", WorkspaceID: "ws-1", Token: "secret-once", Tag: "h-tab-7"})
	var p map[string]any
	if json.Unmarshal(b, &p) != nil {
		t.Fatalf("%s", b)
	}
	aps, _ := p["aps"].(map[string]any)
	alert, _ := aps["alert"].(map[string]any)
	if alert["title"] != "Агент закончил" || alert["subtitle"] != "Сборка iOS" || alert["body"] != "Готово" || aps["thread-id"] != "tab-7" {
		t.Fatalf("aps %v", aps)
	}
	if p["tabId"] != "tab-7" || p["workspaceId"] != "ws-1" || p["kind"] != "done" {
		t.Fatalf("payload %v", p)
	}
	if _, has := p["token"]; has || aps["interruption-level"] != nil {
		t.Fatalf("payload %v", p)
	}
	q := APNsPayload(Message{Kind: "question", Title: "Вопрос", TabID: "t"})
	_ = json.Unmarshal(q, &p)
	if p["aps"].(map[string]any)["interruption-level"] != "time-sensitive" {
		t.Fatalf("question %s", q)
	}
}

// A subscription of the iOS app goes to APNs, not to a Web Push endpoint, and Apple's 410 is what SendTo drops it by.
func TestSendHandsAnAPNsSubscriptionToAPNs(t *testing.T) {
	f := &fakeAPNs{status: 410}
	s := New(Config{Dir: t.TempDir(), APNs: f})
	sub := Subscription{Endpoint: apns.Endpoint(apns.Sandbox, iosToken), Via: "m-1"}
	status, err := s.Send(sub, Message{Kind: "question", Title: "Вопрос", TabID: "tab-1", Tag: "h-tab-1", Token: "once"})
	if status != 410 || err != nil || len(f.got) != 1 {
		t.Fatalf("%d %v %v", status, err, f.got)
	}
	req := f.got[0]
	if req.Env != apns.Sandbox || req.Token != iosToken || !req.Urgent || req.CollapseID == "" || !json.Valid(req.Payload) {
		t.Fatalf("request %+v", req)
	}
	var p map[string]any
	_ = json.Unmarshal(req.Payload, &p)
	if p["machine"] != "m-1" {
		t.Fatalf("payload %s", req.Payload)
	}
	// Without a relay the device is kept: a failure, not a gone token.
	if status, err := New(Config{Dir: t.TempDir()}).Send(sub, Message{Kind: "done"}); status == 410 || err == nil {
		t.Fatalf("no relay: %d %v", status, err)
	}
}
