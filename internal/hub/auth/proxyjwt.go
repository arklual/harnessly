package auth

import (
	"context"
	"crypto"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math/big"
	"net"
	"net/http"
	"net/netip"
	"strings"
	"sync"
	"time"

	"github.com/ly-solutions/harnessly/internal/hub/httpx"
	"github.com/ly-solutions/harnessly/internal/hub/store"
)

// Sign-in by the token a trusted proxy passes on (HUB_PROXY_JWT_*, docs/hub/api.md «Proxy sign-in»). The proxy has
// already signed the person in with its own identity provider and hands the hub the provider's signed token in a
// header. The hub believes the token only from a connection of HUB_TRUSTED_PROXIES, checks its signature against the
// provider's published keys, its audience, issuer and times, and finds the person by the verified email. No cookie is
// set and no session is stored: every request is checked again.
const (
	// proxyProvider is the identity provider name of the identities a proxy sign-in leaves.
	proxyProvider = "proxy"
	// jwksTTL is how long a fetched key set is believed before it is fetched again.
	jwksTTL = time.Hour
	// jwksMinRefresh is the shortest gap between two fetches of the key set, whatever asks (a token with a key id
	// the hub does not know is how a rotation looks, but also how an attack on the key server looks).
	jwksMinRefresh = 30 * time.Second
	// jwtLeeway is how far the proxy's and the hub's clocks may differ for exp and nbf.
	jwtLeeway = 60 * time.Second
	// jwksMaxBody caps what a key server may send.
	jwksMaxBody = 1 << 20
)

// ErrNoAccount is a verified person with no account where HUB_SIGNUP does not let one be made.
var ErrNoAccount = httpx.New(http.StatusForbidden, "no_account", "Для этого адреса нет аккаунта в хабе")

// proxyJWT verifies tokens against a cached JWKS.
type proxyJWT struct {
	s *Service

	mu        sync.RWMutex
	keys      []jwk
	fetchedAt time.Time // the last successful fetch
	triedAt   time.Time // the last fetch, successful or not
	fetchMu   sync.Mutex
}

// jwk is one usable public key of a key set.
type jwk struct {
	kid string
	alg string // RS256 or ES256
	key crypto.PublicKey
}

func newProxyJWT(s *Service) *proxyJWT {
	if !s.cfg.ProxyJWT.On() {
		return nil
	}
	if len(s.cfg.TrustedProxies) == 0 {
		s.log.Warn("HUB_PROXY_JWT_JWKS_URL is set but HUB_TRUSTED_PROXIES is empty: no connection may sign in by proxy token")
	}
	return &proxyJWT{s: s}
}

// peerTrusted says whether the TCP peer of r (never a forwarded address) is a trusted proxy.
func (s *Service) peerTrusted(r *http.Request) bool {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		host = r.RemoteAddr
	}
	a, err := netip.ParseAddr(host)
	if err != nil {
		return false
	}
	a = a.Unmap()
	for _, p := range s.cfg.TrustedProxies {
		if p.Contains(a) {
			return true
		}
	}
	return false
}

// proxyToken returns the token a trusted proxy passed in r, or "" when proxy sign-in is off, the peer is not a
// trusted proxy, or the header is empty.
func (s *Service) proxyToken(r *http.Request) string {
	if s.pj == nil || !s.peerTrusted(r) {
		return ""
	}
	v := strings.TrimSpace(r.Header.Get(s.cfg.ProxyJWT.Header))
	if len(v) > 7 && strings.EqualFold(v[:7], "bearer ") {
		v = strings.TrimSpace(v[7:])
	}
	return v
}

// viaProxyHeader says whether r carries its sign-in the way a proxy does, in a header the proxy adds to every request
// of the browser, including the ones a page of another site makes. That is why CSRF must not take the Authorization
// header as proof of a script's own request when the proxy token travels in it.
func (s *Service) viaProxyHeader(r *http.Request) bool {
	return s.pj != nil && s.cfg.ProxyJWT.Header == "authorization" && s.peerTrusted(r) &&
		strings.HasPrefix(strings.ToLower(r.Header.Get("Authorization")), "bearer ")
}

// authenticateProxy finds the person a proxy token names. It returns nil, nil for a token that is not good, and
// ErrNoAccount for a good one whose person has no account and may not get one.
func (s *Service) authenticateProxy(r *http.Request, token string) (*Principal, error) {
	ctx := r.Context()
	claims, err := s.pj.verify(ctx, token)
	if err != nil {
		s.log.Debug("proxy token refused", "reason", err)
		return nil, nil
	}
	email, name, err := s.pj.person(claims)
	if err != nil {
		s.log.Debug("proxy token refused", "reason", err)
		return nil, nil
	}
	st := s.db.S()
	_, err = st.UserByEmail(ctx, email)
	switch {
	case err == nil:
	case errors.Is(err, store.ErrNotFound):
		if s.cfg.Signup != "open" {
			return nil, ErrNoAccount
		}
	default:
		return nil, err
	}
	// resolve makes the account when there is none and leaves the proxy identity on it, which is what tells a returning
	// person from a first sign-in. The email is a proven one: the provider vouched for it.
	u, isNew, err := s.resolve(ctx, identityInfo{Provider: proxyProvider, Subject: email, Email: email, EmailVerified: true, Name: name}, resolveOpts{})
	if err != nil {
		return nil, err
	}
	if isNew {
		s.Audit(ctx, u.ID, "login", r, proxyProvider)
	}
	admin, err := s.adminFor(ctx, st, u)
	if err != nil {
		return nil, err
	}
	// There is no session behind the request, only a stand-in that says whose it is.
	return &Principal{User: u, Session: store.Session{Kind: KindHub, UserID: u.ID}, Admin: admin}, nil
}

// claims is the payload of a verified token.
type claims map[string]any

// person reads the email (and the name when there is one) out of verified claims.
func (p *proxyJWT) person(c claims) (email, name string, err error) {
	email, _ = c[p.s.cfg.ProxyJWT.EmailClaim].(string)
	email = strings.ToLower(strings.TrimSpace(email))
	if email == "" || !strings.Contains(email, "@") || len(email) > 254 {
		return "", "", fmt.Errorf("no %q claim", p.s.cfg.ProxyJWT.EmailClaim)
	}
	// A provider that says the address is not proven does not vouch for it.
	switch v := c["email_verified"].(type) {
	case bool:
		if !v {
			return "", "", errors.New("email not verified")
		}
	case string:
		if strings.EqualFold(v, "false") {
			return "", "", errors.New("email not verified")
		}
	}
	name, _ = c["name"].(string)
	return email, name, nil
}

// verify checks the token's shape, signature, times, audience and issuer.
func (p *proxyJWT) verify(ctx context.Context, token string) (claims, error) {
	parts := strings.Split(token, ".")
	if len(parts) != 3 {
		return nil, errors.New("not a signed token")
	}
	var head struct {
		Alg string `json:"alg"`
		Kid string `json:"kid"`
	}
	if err := decodeSegment(parts[0], &head); err != nil {
		return nil, fmt.Errorf("header: %w", err)
	}
	if head.Alg != "RS256" && head.Alg != "ES256" {
		return nil, fmt.Errorf("algorithm %q is not accepted", head.Alg)
	}
	sig, err := base64.RawURLEncoding.DecodeString(parts[2])
	if err != nil || len(sig) == 0 {
		return nil, errors.New("signature is not base64url")
	}
	signed := sha256.Sum256([]byte(parts[0] + "." + parts[1]))

	keys, err := p.keysFor(ctx, head.Kid, head.Alg)
	if err != nil {
		return nil, err
	}
	ok := false
	for _, k := range keys {
		if k.check(signed[:], sig) {
			ok = true
			break
		}
	}
	if !ok {
		return nil, errors.New("signature does not match")
	}

	var c claims
	if err := decodeSegment(parts[1], &c); err != nil {
		return nil, fmt.Errorf("payload: %w", err)
	}
	return c, p.checkClaims(c)
}

func (p *proxyJWT) checkClaims(c claims) error {
	cfg := p.s.cfg.ProxyJWT
	now := p.s.now()
	exp, ok := numericDate(c["exp"])
	if !ok {
		return errors.New("no exp claim")
	}
	if !now.Before(exp.Add(jwtLeeway)) {
		return errors.New("token expired")
	}
	if nbf, ok := numericDate(c["nbf"]); ok && now.Add(jwtLeeway).Before(nbf) {
		return errors.New("token not valid yet")
	}
	if !audienceHas(c["aud"], cfg.Audience) {
		return errors.New("audience does not match")
	}
	if cfg.Issuer != "" {
		if iss, _ := c["iss"].(string); iss != cfg.Issuer {
			return errors.New("issuer does not match")
		}
	}
	return nil
}

func numericDate(v any) (time.Time, bool) {
	f, ok := v.(float64)
	if !ok {
		return time.Time{}, false
	}
	return time.Unix(int64(f), 0), true
}

func audienceHas(v any, want string) bool {
	switch a := v.(type) {
	case string:
		return a == want
	case []any:
		for _, x := range a {
			if s, _ := x.(string); s == want {
				return true
			}
		}
	}
	return false
}

func decodeSegment(seg string, v any) error {
	b, err := base64.RawURLEncoding.DecodeString(seg)
	if err != nil {
		return err
	}
	return json.Unmarshal(b, v)
}

// check says whether sig signs the SHA-256 digest with this key.
func (k jwk) check(digest, sig []byte) bool {
	switch pub := k.key.(type) {
	case *rsa.PublicKey:
		return k.alg == "RS256" && rsa.VerifyPKCS1v15(pub, crypto.SHA256, digest, sig) == nil
	case *ecdsa.PublicKey:
		// ES256 carries r and s as two 32-byte numbers, not as DER.
		if k.alg != "ES256" || len(sig) != 64 {
			return false
		}
		return ecdsa.Verify(pub, digest, new(big.Int).SetBytes(sig[:32]), new(big.Int).SetBytes(sig[32:]))
	}
	return false
}

// keysFor returns the keys that may have signed a token with this key id and algorithm. A key id the cache does not
// know sets off one fetch of the key set, as a rotation does, but never sooner than jwksMinRefresh after the last.
func (p *proxyJWT) keysFor(ctx context.Context, kid, alg string) ([]jwk, error) {
	now := p.s.now()
	p.mu.RLock()
	stale := p.fetchedAt.IsZero() || now.Sub(p.fetchedAt) > jwksTTL
	have := p.match(kid, alg)
	p.mu.RUnlock()
	if len(have) > 0 && !stale {
		return have, nil
	}
	if err := p.refresh(ctx); err != nil && len(have) == 0 {
		return nil, err
	}
	p.mu.RLock()
	defer p.mu.RUnlock()
	if keys := p.match(kid, alg); len(keys) > 0 {
		return keys, nil
	}
	return nil, fmt.Errorf("no key %q for %s", kid, alg)
}

// match picks the cached keys of the algorithm: the one with the id, or when the token names none, every one.
// Callers hold mu.
func (p *proxyJWT) match(kid, alg string) []jwk {
	var out []jwk
	for _, k := range p.keys {
		if k.alg == alg && (kid == "" || k.kid == kid) {
			out = append(out, k)
		}
	}
	return out
}

// refresh fetches the key set unless it was tried less than jwksMinRefresh ago. Parallel callers wait for one fetch.
func (p *proxyJWT) refresh(ctx context.Context) error {
	p.fetchMu.Lock()
	defer p.fetchMu.Unlock()
	now := p.s.now()
	p.mu.RLock()
	tried := p.triedAt
	p.mu.RUnlock()
	if !tried.IsZero() && now.Sub(tried) < jwksMinRefresh {
		return nil
	}
	p.mu.Lock()
	p.triedAt = now
	p.mu.Unlock()

	keys, err := p.fetch(ctx)
	if err != nil {
		p.s.log.Warn("proxy token keys not fetched", "error", err)
		return err
	}
	p.mu.Lock()
	p.keys, p.fetchedAt = keys, now
	p.mu.Unlock()
	return nil
}

func (p *proxyJWT) fetch(ctx context.Context) ([]jwk, error) {
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, p.s.cfg.ProxyJWT.JWKSURL, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Accept", "application/json")
	res, err := p.s.client.Do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("key server answered %d", res.StatusCode)
	}
	body, err := io.ReadAll(io.LimitReader(res.Body, jwksMaxBody))
	if err != nil {
		return nil, err
	}
	var set struct {
		Keys []struct {
			Kty string `json:"kty"`
			Kid string `json:"kid"`
			Use string `json:"use"`
			Alg string `json:"alg"`
			N   string `json:"n"`
			E   string `json:"e"`
			Crv string `json:"crv"`
			X   string `json:"x"`
			Y   string `json:"y"`
		} `json:"keys"`
	}
	if err := json.Unmarshal(body, &set); err != nil {
		return nil, fmt.Errorf("key set is not JSON: %w", err)
	}
	var out []jwk
	for _, k := range set.Keys {
		if k.Use != "" && k.Use != "sig" {
			continue
		}
		switch k.Kty {
		case "RSA":
			if k.Alg != "" && k.Alg != "RS256" {
				continue
			}
			n, e := b64Int(k.N), b64Int(k.E)
			if n == nil || e == nil || !e.IsInt64() || e.Int64() < 3 || e.Int64() > 1<<31-1 || n.BitLen() < 2048 {
				continue
			}
			out = append(out, jwk{kid: k.Kid, alg: "RS256", key: &rsa.PublicKey{N: n, E: int(e.Int64())}})
		case "EC":
			if k.Crv != "P-256" || (k.Alg != "" && k.Alg != "ES256") {
				continue
			}
			x, y := b64Int(k.X), b64Int(k.Y)
			if x == nil || y == nil {
				continue
			}
			pub, ok := p256Key(x, y)
			if !ok {
				continue
			}
			out = append(out, jwk{kid: k.Kid, alg: "ES256", key: pub})
		}
	}
	if len(out) == 0 {
		return nil, errors.New("key set has no usable RS256 or ES256 key")
	}
	return out, nil
}

func b64Int(s string) *big.Int {
	b, err := base64.RawURLEncoding.DecodeString(strings.TrimRight(s, "="))
	if err != nil || len(b) == 0 {
		return nil
	}
	return new(big.Int).SetBytes(b)
}

// p256Key is the P-256 public key at (x, y), when the point is on the curve.
func p256Key(x, y *big.Int) (*ecdsa.PublicKey, bool) {
	pub := &ecdsa.PublicKey{Curve: elliptic.P256(), X: x, Y: y}
	if _, err := pub.ECDH(); err != nil {
		return nil, false
	}
	return pub, true
}
