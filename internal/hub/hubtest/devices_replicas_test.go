package hubtest_test

import (
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"

	"github.com/ly-solutions/harnessly/internal/hub/devices"
	"github.com/ly-solutions/harnessly/internal/hub/store"
	"github.com/ly-solutions/harnessly/internal/hubproto"
)

// A desktop shell linked to one replica is reached from the other through the devices' own path of the hop
// (HRN-1900), and the machines' directory knows nothing of it.
func TestAnotherReplicaReachesTheDevice(t *testing.T) {
	a, b := replicas(t)
	p := a.SignIn("owner@example.com")
	if err := a.DB.S().SetSwitch(context.Background(), store.Switch{Feature: devices.Switch, Person: "owner@example.com",
		Machine: store.Wildcard, Enabled: true, UpdatedAt: a.Clock.Now()}); err != nil {
		t.Fatal(err)
	}
	pub, priv, _ := ed25519.GenerateKey(rand.Reader)
	r := p.Do("POST", "/api/me/devices", devices.PairRequest{Name: "Mac", OS: "macos", PublicKey: base64.StdEncoding.EncodeToString(pub)})
	var v devices.View
	r.JSON(&v)
	if r.Code != http.StatusCreated {
		t.Fatalf("pair: %d %s", r.Code, r.Body)
	}
	host, _ := hubproto.DialHost(a.Cfg.PublicURL)
	auth, _ := hubproto.SignDeviceDial(priv, v.ID, a.Clock.Now(), host)
	hd := http.Header{}
	hd.Set("Authorization", auth)
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	conn, _, err := websocket.Dial(ctx, "ws"+strings.TrimPrefix(a.URL, "http")+hubproto.DeviceDialPath, &websocket.DialOptions{HTTPHeader: hd})
	if err != nil {
		t.Fatal(err)
	}
	defer conn.CloseNow()
	go func() {
		for {
			_, data, err := conn.Read(context.Background())
			if err != nil {
				return
			}
			var req struct {
				ID   json.RawMessage `json:"id"`
				Tool string          `json:"tool"`
			}
			if json.Unmarshal(data, &req) != nil || req.ID == nil {
				continue
			}
			out, _ := json.Marshal(map[string]any{"id": req.ID, "ok": true, "result": map[string]string{"tool": req.Tool}})
			_ = conn.Write(context.Background(), websocket.MessageText, out)
		}
	}()
	var l interface {
		Call(context.Context, string, any) (json.RawMessage, error)
	}
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		if got := b.Hub.DeviceRegistry.Get(v.ID); got != nil && got.Remote() {
			l = got
			break
		}
		time.Sleep(20 * time.Millisecond)
	}
	if l == nil {
		t.Fatal("replica b does not see the device of replica a")
	}
	raw, err := l.Call(context.Background(), hubproto.OpDeviceCall, hubproto.DeviceCall{Tool: "screenshot"})
	if err != nil || !strings.Contains(string(raw), "screenshot") {
		t.Fatalf("call through the hop: %s %v", raw, err)
	}
	if b.Hub.Registry.Get(v.ID) != nil {
		t.Fatal("the device is in the machines' registry")
	}
	if _, ok := ownerOf(t, a, v.ID); ok {
		t.Fatal("the device is in the machines' directory")
	}
}
