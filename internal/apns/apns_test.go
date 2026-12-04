package apns

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"io"
	"math/big"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

const tok = "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90"

func TestEndpointRoundTrip(t *testing.T) {
	e := Endpoint(Production, strings.ToUpper(tok))
	env, token, ok := ParseEndpoint(e)
	if !ok || env != Production || token != tok {
		t.Fatalf("%q → %q %q %v", e, env, token, ok)
	}
	for _, bad := range []string{"https://web.push.apple.com/x", "apns:prod:" + tok, "apns:sandbox:zz", "apns:sandbox:" + tok[:10]} {
		if _, _, ok := ParseEndpoint(bad); ok {
			t.Fatalf("%q parsed", bad)
		}
	}
}

func newKey(t *testing.T) (*Key, *ecdsa.PublicKey) {
	t.Helper()
	priv, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	der, err := x509.MarshalPKCS8PrivateKey(priv)
	if err != nil {
		t.Fatal(err)
	}
	p8 := pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: der})
	k, err := ParseKey(p8, "KEY123", "TEAM456", "ru.harnessly.app")
	if err != nil {
		t.Fatal(err)
	}
	return k, &priv.PublicKey
}

func TestParseKeyRefusesWhatIsNotAP8(t *testing.T) {
	if _, err := ParseKey([]byte("nope"), "k", "t", "x"); err == nil {
		t.Fatal("not PEM was taken")
	}
	if _, err := ParseKey(nil, "", "t", "x"); err == nil {
		t.Fatal("no key id was taken")
	}
}

// One request: the provider token is an ES256 JWT of the team that the key's public half verifies, the headers say the
// topic, the priority and the collapse id, and the payload goes as it is.
func TestSendSignsAndPosts(t *testing.T) {
	key, pub := newKey(t)
	var got *http.Request
	var gotBody []byte
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		got = r
		gotBody, _ = io.ReadAll(r.Body)
		w.WriteHeader(200)
	}))
	defer srv.Close()
	now := time.Unix(1_800_000_000, 0)
	c := &Client{Key: key, Client: srv.Client(), Now: func() time.Time { return now }, Hosts: map[string]string{Production: srv.URL}}
	payload := json.RawMessage(`{"aps":{"alert":{"title":"Готово"}}}`)
	status, err := c.Send(context.Background(), Request{Env: Production, Token: tok, Payload: payload, CollapseID: "conv-1", Urgent: true})
	if err != nil || status != 200 {
		t.Fatalf("%d %v", status, err)
	}
	if got.URL.Path != "/3/device/"+tok || got.Header.Get("apns-topic") != "ru.harnessly.app" || got.Header.Get("apns-priority") != "10" ||
		got.Header.Get("apns-collapse-id") != "conv-1" || got.Header.Get("apns-push-type") != "alert" || string(gotBody) != string(payload) {
		t.Fatalf("request: %s %v %s", got.URL.Path, got.Header, gotBody)
	}
	bearer := strings.TrimPrefix(got.Header.Get("authorization"), "bearer ")
	parts := strings.Split(bearer, ".")
	if len(parts) != 3 {
		t.Fatalf("token %q", bearer)
	}
	enc := base64.RawURLEncoding
	var header, claims map[string]any
	h, _ := enc.DecodeString(parts[0])
	cl, _ := enc.DecodeString(parts[1])
	_ = json.Unmarshal(h, &header)
	_ = json.Unmarshal(cl, &claims)
	if header["alg"] != "ES256" || header["kid"] != "KEY123" || claims["iss"] != "TEAM456" || claims["iat"] != float64(now.Unix()) {
		t.Fatalf("jwt %v %v", header, claims)
	}
	sig, _ := enc.DecodeString(parts[2])
	digest := sha256.Sum256([]byte(parts[0] + "." + parts[1]))
	if len(sig) != 64 || !ecdsa.Verify(pub, digest[:], new(big.Int).SetBytes(sig[:32]), new(big.Int).SetBytes(sig[32:])) {
		t.Fatal("the signature does not verify")
	}
	// The provider token is reused within its life.
	first := bearer
	if _, err := c.Send(context.Background(), Request{Env: Production, Token: tok, Payload: payload}); err != nil {
		t.Fatal(err)
	}
	if strings.TrimPrefix(got.Header.Get("authorization"), "bearer ") != first || got.Header.Get("apns-priority") != "5" {
		t.Fatal("the token was not reused or the priority is wrong")
	}
}

// A token Apple says is gone answers 410 so the sender forgets the device; other refusals keep their status.
func TestSendMapsAGoneTokenTo410(t *testing.T) {
	key, _ := newKey(t)
	reason := "Unregistered"
	code := 410
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(code)
		_, _ = w.Write([]byte(`{"reason":"` + reason + `"}`))
	}))
	defer srv.Close()
	c := &Client{Key: key, Client: srv.Client(), Hosts: map[string]string{Sandbox: srv.URL}}
	req := Request{Env: Sandbox, Token: tok, Payload: json.RawMessage(`{}`)}
	if status, err := c.Send(context.Background(), req); status != 410 || err == nil {
		t.Fatalf("Unregistered: %d %v", status, err)
	}
	reason, code = "BadDeviceToken", 400
	if status, _ := c.Send(context.Background(), req); status != 410 {
		t.Fatalf("BadDeviceToken: %d", status)
	}
	reason, code = "TooManyRequests", 429
	if status, _ := c.Send(context.Background(), req); status != 429 {
		t.Fatalf("TooManyRequests: %d", status)
	}
	if status, _ := c.Send(context.Background(), Request{Env: "prod", Token: tok, Payload: json.RawMessage(`{}`)}); status != 400 {
		t.Fatalf("bad env: %d", status)
	}
}
