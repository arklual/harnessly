package pushapns

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"github.com/ly-solutions/harnessly/internal/apns"
	"github.com/ly-solutions/harnessly/internal/hub/config"
	"github.com/ly-solutions/harnessly/internal/hub/store"
)

type fakeSender struct{ got []apns.Request }

func (f *fakeSender) Send(_ context.Context, req apns.Request) (int, error) {
	f.got = append(f.got, req)
	return 200, nil
}

const raw = `{"requestId":"r1","env":"production","token":"a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90","payload":{"aps":{}},"urgent":true}` // gitleaks:allow (a made-up APNs device token)

// Without a key the hub refuses with 501 and keeps the request id, so the machine is answered at once.
func TestWithoutAKeyThePushIsRefused(t *testing.T) {
	s, err := New(config.APNsConfig{})
	if err != nil {
		t.Fatal(err)
	}
	res := s.Push(context.Background(), store.Machine{ID: "m"}, json.RawMessage(raw))
	if res.Status != 501 || res.RequestID != "r1" {
		t.Fatalf("%+v", res)
	}
	if _, err := New(config.APNsConfig{Key: "not a key", KeyID: "k", TeamID: "t", Topic: "x"}); err == nil {
		t.Fatal("a bad key was taken")
	}
}

// A machine's push is sent as it came; past the limit of a minute the hub answers 429 until the next minute.
func TestPushIsSentAndLimitedPerMachine(t *testing.T) {
	f := &fakeSender{}
	now := time.Unix(1_800_000_000, 0)
	s := &Service{Sender: f, PerMinute: 2, Now: func() time.Time { return now }}
	m := store.Machine{ID: "m-1"}
	for i := 0; i < 2; i++ {
		if res := s.Push(context.Background(), m, json.RawMessage(raw)); res.Status != 200 || res.RequestID != "r1" {
			t.Fatalf("%d: %+v", i, res)
		}
	}
	if res := s.Push(context.Background(), m, json.RawMessage(raw)); res.Status != 429 {
		t.Fatalf("over the limit: %+v", res)
	}
	if res := s.Push(context.Background(), store.Machine{ID: "m-2"}, json.RawMessage(raw)); res.Status != 200 {
		t.Fatalf("another machine: %+v", res)
	}
	now = now.Add(time.Minute)
	if res := s.Push(context.Background(), m, json.RawMessage(raw)); res.Status != 200 {
		t.Fatalf("next minute: %+v", res)
	}
	if len(f.got) != 4 || f.got[0].Env != apns.Production || !f.got[0].Urgent {
		t.Fatalf("%+v", f.got)
	}
}
