package machines

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/ly-solutions/harnessly/internal/apns"
	"github.com/ly-solutions/harnessly/internal/jsvalue"
	"github.com/ly-solutions/harnessly/internal/push"
)

// The iOS app registers its APNs device token on the same route as a browser's subscription; it is stored as a mobile
// device under the app's name, and a malformed token is refused (HRN-1903).
func TestTheIOSAppRegistersItsDeviceToken(t *testing.T) {
	sender := push.New(push.Config{Dir: t.TempDir()})
	s := &service{cfg: Config{Push: sender, Log: func(string, string, ...any) {}}}
	token := "A1B2C3D4E5F60718293A4B5C6D7E8F90A1B2C3D4E5F60718293A4B5C6D7E8F90" // gitleaks:allow (a made-up APNs device token)
	r := httptest.NewRequest(http.MethodPost, "/api/push/subscribe", nil)
	r.Header.Set("User-Agent", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148")
	body := jsvalue.NewObject("apns", jsvalue.NewObject("env", "production", "token", token), "deviceId", "dev-ios", "machine", "m-1")
	if status, _, _ := s.subscribe(r, body); status != 200 {
		t.Fatalf("status %d", status)
	}
	subs := sender.Store.Subscriptions()
	if len(subs) != 1 {
		t.Fatalf("%+v", subs)
	}
	sub := subs[0]
	if sub.Endpoint != apns.Endpoint(apns.Production, token) || sub.Mobile == nil || !*sub.Mobile || sub.Name != push.NativeAppName("iPhone") ||
		sub.DeviceID != "dev-ios" || sub.Via != "m-1" {
		t.Fatalf("%+v", sub)
	}
	bad := jsvalue.NewObject("apns", jsvalue.NewObject("env", "production", "token", "xyz"))
	if status, _, _ := s.subscribe(httptest.NewRequest(http.MethodPost, "/api/push/subscribe", nil), bad); status != 400 {
		t.Fatalf("bad token: %d", status)
	}
}
