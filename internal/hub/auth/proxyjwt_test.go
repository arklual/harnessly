package auth

import (
	"crypto"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/json"
	"math/big"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

// keyServer serves a JWKS and counts how often it was asked.
type keyServer struct {
	srv  *httptest.Server
	hits atomic.Int32
	keys atomic.Pointer[[]map[string]string]
}

func newKeyServer(t *testing.T, keys ...map[string]string) *keyServer {
	t.Helper()
	k := &keyServer{}
	k.set(keys...)
	k.srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		k.hits.Add(1)
		_ = json.NewEncoder(w).Encode(map[string]any{"keys": *k.keys.Load()})
	}))
	t.Cleanup(k.srv.Close)
	return k
}

func (k *keyServer) set(keys ...map[string]string) { k.keys.Store(&keys) }

// signer mints tokens with a key of its own.
type signer struct {
	kid string
	rsa *rsa.PrivateKey
	ec  *ecdsa.PrivateKey
}

func newRSASigner(t *testing.T, kid string) *signer {
	t.Helper()
	k, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	return &signer{kid: kid, rsa: k}
}

func newECSigner(t *testing.T, kid string) *signer {
	t.Helper()
	k, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	return &signer{kid: kid, ec: k}
}

func (s *signer) jwk() map[string]string {
	if s.rsa != nil {
		return map[string]string{"kty": "RSA", "kid": s.kid, "use": "sig", "alg": "RS256",
			"n": b64(s.rsa.N.Bytes()), "e": b64(big.NewInt(int64(s.rsa.E)).Bytes())}
	}
	return map[string]string{"kty": "EC", "kid": s.kid, "use": "sig", "alg": "ES256", "crv": "P-256",
		"x": b64(s.ec.X.FillBytes(make([]byte, 32))), "y": b64(s.ec.Y.FillBytes(make([]byte, 32)))}
}

func (s *signer) token(t *testing.T, claims map[string]any) string {
	t.Helper()
	alg := "RS256"
	if s.ec != nil {
		alg = "ES256"
	}
	h, _ := json.Marshal(map[string]string{"alg": alg, "kid": s.kid, "typ": "JWT"})
	c, _ := json.Marshal(claims)
	in := b64(h) + "." + b64(c)
	sum := sha256.Sum256([]byte(in))
	var sig []byte
	if s.rsa != nil {
		var err error
		if sig, err = rsa.SignPKCS1v15(rand.Reader, s.rsa, crypto.SHA256, sum[:]); err != nil {
			t.Fatal(err)
		}
	} else {
		r, ss, err := ecdsa.Sign(rand.Reader, s.ec, sum[:])
		if err != nil {
			t.Fatal(err)
		}
		sig = append(r.FillBytes(make([]byte, 32)), ss.FillBytes(make([]byte, 32))...)
	}
	return in + "." + b64(sig)
}

const proxyAud = "hub"

func (e *testEnv) claims(email string, extra ...any) map[string]any {
	now := e.clock.Now()
	c := map[string]any{"email": email, "aud": proxyAud, "iss": "https://idp.example.org", "iat": now.Unix(), "exp": now.Add(time.Hour).Unix()}
	for i := 0; i+1 < len(extra); i += 2 {
		if extra[i+1] == nil {
			delete(c, extra[i].(string))
		} else {
			c[extra[i].(string)] = extra[i+1]
		}
	}
	return c
}

func proxyEnv(t *testing.T, ks *keyServer, more ...envOpt) *testEnv {
	t.Helper()
	opts := []envOpt{
		withEnv("HUB_PROXY_JWT_JWKS_URL", ks.srv.URL), withEnv("HUB_PROXY_JWT_AUDIENCE", proxyAud),
		withEnv("HUB_PROXY_JWT_ISSUER", "https://idp.example.org"),
	}
	return newEnv(t, append(opts, more...)...)
}

// asProxy calls GET /api/me with only the proxy's header: a client with no cookie.
func (e *testEnv) asProxy(token string) response {
	e.t.Helper()
	return e.do(e.newClient(), "GET", "/api/me", nil, "X-Forwarded-Access-Token", token)
}

func TestProxyTokenSignsInAnExistingAccount(t *testing.T) {
	sg := newRSASigner(t, "k1")
	ks := newKeyServer(t, sg.jwk())
	e := proxyEnv(t, ks)
	e.signInWith(e.newClient(), "alice@example.org")

	res := e.asProxy(sg.token(t, e.claims("Alice@Example.org")))
	if res.StatusCode != 200 {
		t.Fatalf("%d %s", res.StatusCode, res.Body)
	}
	var me struct{ User UserView }
	res.json(&me)
	if me.User.Email != "alice@example.org" {
		t.Fatalf("%+v", me.User)
	}
	if len(res.Cookies()) != 0 {
		t.Fatalf("a cookie was set: %v", res.Cookies())
	}
	// The key set is cached: a second request does not fetch it again.
	if res := e.asProxy(sg.token(t, e.claims("alice@example.org"))); res.StatusCode != 200 {
		t.Fatalf("%d", res.StatusCode)
	}
	if n := ks.hits.Load(); n != 1 {
		t.Fatalf("key set fetched %d times", n)
	}
}

func TestProxyTokenMakesTheAccountWhenSignupIsOpen(t *testing.T) {
	sg := newECSigner(t, "e1")
	ks := newKeyServer(t, sg.jwk())
	e := proxyEnv(t, ks)

	res := e.asProxy(sg.token(t, e.claims("dan@example.org", "name", "Dan")))
	if res.StatusCode != 200 {
		t.Fatalf("%d %s", res.StatusCode, res.Body)
	}
	var me struct{ User UserView }
	res.json(&me)
	if me.User.Email != "dan@example.org" || me.User.Name != "Dan" {
		t.Fatalf("%+v", me.User)
	}
	// The same person next time is the same account.
	var again struct{ User UserView }
	e.asProxy(sg.token(t, e.claims("dan@example.org"))).json(&again)
	if again.User.ID != me.User.ID {
		t.Fatalf("two accounts: %s and %s", me.User.ID, again.User.ID)
	}
}

func TestProxyTokenIsRefused(t *testing.T) {
	sg := newRSASigner(t, "k1")
	other := newRSASigner(t, "k1")
	ks := newKeyServer(t, sg.jwk())
	e := proxyEnv(t, ks)
	e.signInWith(e.newClient(), "alice@example.org")

	for name, tc := range map[string]struct {
		token string
		code  int
	}{
		"wrong audience":       {sg.token(t, e.claims("alice@example.org", "aud", "another-service")), 401},
		"audience in a list":   {sg.token(t, e.claims("alice@example.org", "aud", []string{"x", proxyAud})), 200},
		"wrong issuer":         {sg.token(t, e.claims("alice@example.org", "iss", "https://evil.example")), 401},
		"expired":              {sg.token(t, e.claims("alice@example.org", "exp", e.clock.Now().Add(-5*time.Minute).Unix())), 401},
		"within the leeway":    {sg.token(t, e.claims("alice@example.org", "exp", e.clock.Now().Add(-20*time.Second).Unix())), 200},
		"not valid yet":        {sg.token(t, e.claims("alice@example.org", "nbf", e.clock.Now().Add(10*time.Minute).Unix())), 401},
		"no expiry":            {sg.token(t, e.claims("alice@example.org", "exp", nil)), 401},
		"email claim absent":   {sg.token(t, e.claims("alice@example.org", "email", nil)), 401},
		"email not verified":   {sg.token(t, e.claims("alice@example.org", "email_verified", false)), 401},
		"signed by a stranger": {other.token(t, e.claims("alice@example.org")), 401},
		"garbage":              {"not.a.token", 401},
		"not three parts":      {"abc", 401},
	} {
		if res := e.asProxy(tc.token); res.StatusCode != tc.code {
			t.Errorf("%s: %d %s", name, res.StatusCode, res.Body)
		}
	}

	// alg=none is never accepted, whatever the claims say.
	h := b64([]byte(`{"alg":"none","kid":"k1"}`))
	c, _ := json.Marshal(e.claims("alice@example.org"))
	if res := e.asProxy(h + "." + b64(c) + "."); res.StatusCode != 401 {
		t.Errorf("alg none: %d", res.StatusCode)
	}
	// HS256 with the public key as the secret is not accepted either.
	h = b64([]byte(`{"alg":"HS256","kid":"k1"}`))
	if res := e.asProxy(h + "." + b64(c) + "." + b64([]byte("x"))); res.StatusCode != 401 {
		t.Errorf("alg HS256: %d", res.StatusCode)
	}
}

func TestProxyEmailClaimIsConfigurable(t *testing.T) {
	sg := newRSASigner(t, "k1")
	ks := newKeyServer(t, sg.jwk())
	e := proxyEnv(t, ks, withEnv("HUB_PROXY_JWT_EMAIL_CLAIM", "mail"), withEnv("HUB_PROXY_JWT_HEADER", "X-Id-Token"))
	c := e.claims("eve@example.org", "email", nil, "mail", "eve@example.org")
	res := e.do(e.newClient(), "GET", "/api/me", nil, "X-Id-Token", sg.token(t, c))
	if res.StatusCode != 200 {
		t.Fatalf("%d %s", res.StatusCode, res.Body)
	}
	// The default header is not read when another one is named.
	if res := e.asProxy(sg.token(t, c)); res.StatusCode != 401 {
		t.Fatalf("%d", res.StatusCode)
	}
}

func TestProxyTokenFromAnUntrustedPeerIsIgnored(t *testing.T) {
	sg := newRSASigner(t, "k1")
	ks := newKeyServer(t, sg.jwk())
	e := proxyEnv(t, ks, withEnv("HUB_TRUSTED_PROXIES", "10.0.0.0/8"))
	e.signInWith(e.newClient(), "alice@example.org")
	if res := e.asProxy(sg.token(t, e.claims("alice@example.org"))); res.StatusCode != 401 {
		t.Fatalf("%d %s", res.StatusCode, res.Body)
	}
	if n := ks.hits.Load(); n != 0 {
		t.Fatalf("an untrusted peer made the hub fetch keys %d times", n)
	}
}

func TestProxyTokenNeedsAnAccountWhenSignupIsClosed(t *testing.T) {
	sg := newRSASigner(t, "k1")
	ks := newKeyServer(t, sg.jwk())
	e := proxyEnv(t, ks, withEnv("HUB_SIGNUP", "invite"), withEnv("HUB_ADMIN_EMAILS", "alice@example.org"))
	e.signInWith(e.newClient(), "alice@example.org")

	res := e.asProxy(sg.token(t, e.claims("mallory@example.org")))
	if res.StatusCode != 403 || res.errCode() != "no_account" {
		t.Fatalf("%d %s", res.StatusCode, res.Body)
	}
	// An account that exists signs in all the same.
	if res := e.asProxy(sg.token(t, e.claims("alice@example.org"))); res.StatusCode != 200 {
		t.Fatalf("%d %s", res.StatusCode, res.Body)
	}
}

func TestProxyKeySetIsRefetchedForAnUnknownKeyAtMostEveryHalfMinute(t *testing.T) {
	a, b := newRSASigner(t, "a"), newECSigner(t, "b")
	ks := newKeyServer(t, a.jwk())
	e := proxyEnv(t, ks)

	if res := e.asProxy(a.token(t, e.claims("alice@example.org"))); res.StatusCode != 200 {
		t.Fatalf("%d %s", res.StatusCode, res.Body)
	}
	ks.set(a.jwk(), b.jwk()) // the provider rotates
	tok := b.token(t, e.claims("alice@example.org"))
	if res := e.asProxy(tok); res.StatusCode != 401 {
		t.Fatalf("a new key was believed before a refetch was allowed: %d", res.StatusCode)
	}
	if n := ks.hits.Load(); n != 1 {
		t.Fatalf("fetched %d times inside the gap", n)
	}
	e.clock.Advance(jwksMinRefresh + time.Second)
	if res := e.asProxy(tok); res.StatusCode != 200 {
		t.Fatalf("%d %s", res.StatusCode, res.Body)
	}
	if n := ks.hits.Load(); n != 2 {
		t.Fatalf("fetched %d times", n)
	}
	// A token with a key nobody has makes one more fetch after the gap, not one per request.
	ghost := newRSASigner(t, "ghost").token(t, e.claims("alice@example.org"))
	e.clock.Advance(jwksMinRefresh + time.Second)
	for range 5 {
		if res := e.asProxy(ghost); res.StatusCode != 401 {
			t.Fatalf("%d", res.StatusCode)
		}
	}
	if n := ks.hits.Load(); n != 3 {
		t.Fatalf("fetched %d times", n)
	}
}

func TestProxyKeysSurviveAnUnreachableKeyServer(t *testing.T) {
	sg := newRSASigner(t, "k1")
	ks := newKeyServer(t, sg.jwk())
	e := proxyEnv(t, ks)
	if res := e.asProxy(sg.token(t, e.claims("alice@example.org"))); res.StatusCode != 200 {
		t.Fatal(res.StatusCode)
	}
	ks.srv.Close()
	e.clock.Advance(2 * time.Hour) // the cache is stale, the fetch fails: the keys it has still hold
	if res := e.asProxy(sg.token(t, e.claims("alice@example.org"))); res.StatusCode != 200 {
		t.Fatalf("%d %s", res.StatusCode, res.Body)
	}
}

func TestProxyTokenGetsNoCookieNoLogoutAndNoCSRFPass(t *testing.T) {
	sg := newRSASigner(t, "k1")
	ks := newKeyServer(t, sg.jwk())
	e := proxyEnv(t, ks, withEnv("HUB_PROXY_JWT_HEADER", "Authorization"))
	tok := "Bearer " + sg.token(t, e.claims("alice@example.org"))
	c := e.newClient()

	if res := e.do(c, "GET", "/api/me", nil, "Authorization", tok); res.StatusCode != 200 || len(res.Cookies()) != 0 {
		t.Fatalf("%d %v", res.StatusCode, res.Cookies())
	}
	// Logout does nothing and sets nothing.
	res := e.do(c, "POST", "/api/auth/logout", map[string]string{}, "Authorization", tok)
	if res.StatusCode != 204 || len(res.Cookies()) != 0 {
		t.Fatalf("%d %v", res.StatusCode, res.Cookies())
	}
	if res := e.do(c, "GET", "/api/me", nil, "Authorization", tok); res.StatusCode != 200 {
		t.Fatalf("logout ended the sign-in: %d", res.StatusCode)
	}
	// The Authorization header is the proxy's, not proof of a script: a form-like write is still refused.
	req, _ := http.NewRequest("PATCH", e.srv.URL+"/api/me", strings.NewReader("name=x"))
	req.Header.Set("Authorization", tok)
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	got, err := c.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	got.Body.Close()
	if got.StatusCode != 403 {
		t.Fatalf("a form write passed: %d", got.StatusCode)
	}
	// A JSON write from the same origin does.
	if res := e.do(c, "PATCH", "/api/me", map[string]string{"name": "Alice"}, "Authorization", tok); res.StatusCode != 200 {
		t.Fatalf("%d %s", res.StatusCode, res.Body)
	}
	// And one from another site does not, JSON or not.
	if res := e.do(c, "PATCH", "/api/me", map[string]string{"name": "x"}, "Authorization", tok, "Sec-Fetch-Site", "cross-site"); res.StatusCode != 403 {
		t.Fatalf("%d", res.StatusCode)
	}
}

func TestProxyIsOffWithoutAKeySet(t *testing.T) {
	sg := newRSASigner(t, "k1")
	e := newEnv(t)
	if res := e.asProxy(sg.token(t, e.claims("alice@example.org"))); res.StatusCode != 401 {
		t.Fatalf("%d", res.StatusCode)
	}
}
