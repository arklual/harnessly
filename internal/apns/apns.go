package apns

import (
	"bytes"
	"context"
	"crypto/ecdsa"
	"crypto/rand"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"encoding/pem"
	"errors"
	"io"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Package apns sends notifications to a native app (the iOS shell, HRN-1903) through Apple's push service. A WKWebView
// has no service worker, so the app gets no Web Push: it registers its device token as a push subscription whose
// endpoint is "apns:<env>:<hex token>" (Endpoint), and the key that signs requests to Apple is the developer account's,
// so only the hub holds it (Client). A runtime hands its notifications to the hub over its machine's link.

// Expiration is how long Apple keeps a notification for a device that is offline, as a Web Push TTL.
const Expiration = 6 * time.Hour

// Scheme starts the endpoint of a native app's subscription.
const Scheme = "apns:"

// APNs environments: a build from Xcode talks to the sandbox, TestFlight and the App Store to production.
const (
	Production = "production"
	Sandbox    = "sandbox"
)

// Endpoint is the subscription endpoint of a device token.
func Endpoint(env, token string) string { return Scheme + env + ":" + strings.ToLower(token) }

// ParseEndpoint splits an "apns:<env>:<token>" endpoint; ok is false for any other endpoint or a malformed one.
func ParseEndpoint(endpoint string) (env, token string, ok bool) {
	rest, found := strings.CutPrefix(endpoint, Scheme)
	if !found {
		return "", "", false
	}
	env, token, found = strings.Cut(rest, ":")
	if !found || (env != Production && env != Sandbox) || !ValidToken(token) {
		return "", "", false
	}
	return env, token, true
}

// ValidToken: a device token is hex, 32 bytes today and up to 100 by Apple's word.
func ValidToken(token string) bool {
	if len(token) < 64 || len(token) > 200 || len(token)%2 != 0 {
		return false
	}
	_, err := hex.DecodeString(token)
	return err == nil
}

// Request is one notification for one device: what a runtime sends its hub and the hub sends Apple.
type Request struct {
	Env   string `json:"env"`
	Token string `json:"token"`
	// Payload is the JSON body Apple delivers to the app (APNsPayload).
	Payload json.RawMessage `json:"payload"`
	// CollapseID replaces an older notification of the same conversation, as a Web Push Topic does.
	CollapseID string `json:"collapseId,omitempty"`
	// Urgent is a question or an action waiting for the person: priority 10 and a time-sensitive alert.
	Urgent bool `json:"urgent,omitempty"`
}

// Key is the developer account's key for Apple's push service (a .p8 from Certificates, Identifiers & Profiles →
// Keys) and what it signs for.
type Key struct {
	KeyID  string
	TeamID string
	// Topic is the app's bundle id (ru.harnessly.app).
	Topic string
	key   *ecdsa.PrivateKey
}

// ParseKey reads a .p8 (PKCS#8 PEM of a P-256 key).
func ParseKey(p8 []byte, keyID, teamID, topic string) (*Key, error) {
	if keyID == "" || teamID == "" || topic == "" {
		return nil, errors.New("apns: key id, team id and topic are required")
	}
	block, _ := pem.Decode(p8)
	if block == nil {
		return nil, errors.New("apns: the key is not PEM")
	}
	k, err := x509.ParsePKCS8PrivateKey(block.Bytes)
	if err != nil {
		return nil, errors.New("apns: the key is not PKCS#8: " + err.Error())
	}
	ec, ok := k.(*ecdsa.PrivateKey)
	if !ok {
		return nil, errors.New("apns: the key is not an EC key")
	}
	return &Key{KeyID: keyID, TeamID: teamID, Topic: topic, key: ec}, nil
}

// Hosts are Apple's push hosts of each environment; tests point them at a server of their own.
var Hosts = map[string]string{
	Production: "https://api.push.apple.com",
	Sandbox:    "https://api.sandbox.push.apple.com",
}

// tokenTTL: Apple refuses a provider token older than an hour and one renewed more often than every 20 minutes.
const tokenTTL = 50 * time.Minute

// Client sends to Apple with a provider token (JWT ES256) of Key.
type Client struct {
	Key *Key
	// Client must speak HTTP/2: Go's default transport does over TLS.
	Client *http.Client
	Now    func() time.Time
	Hosts  map[string]string

	mu      sync.Mutex
	token   string
	tokenAt time.Time
}

func (c *Client) now() time.Time {
	if c.Now != nil {
		return c.Now()
	}
	return time.Now()
}

func (c *Client) providerToken() (string, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	now := c.now()
	if c.token != "" && now.Sub(c.tokenAt) < tokenTTL {
		return c.token, nil
	}
	enc := base64.RawURLEncoding
	header, _ := json.Marshal(map[string]string{"alg": "ES256", "kid": c.Key.KeyID})
	claims, _ := json.Marshal(map[string]any{"iss": c.Key.TeamID, "iat": now.Unix()})
	unsigned := enc.EncodeToString(header) + "." + enc.EncodeToString(claims)
	digest := sha256.Sum256([]byte(unsigned))
	r, s, err := ecdsa.Sign(rand.Reader, c.Key.key, digest[:])
	if err != nil {
		return "", err
	}
	sig := make([]byte, 64)
	r.FillBytes(sig[:32])
	s.FillBytes(sig[32:])
	c.token, c.tokenAt = unsigned+"."+enc.EncodeToString(sig), now
	return c.token, nil
}

// Send posts one notification. A token Apple calls bad or unregistered answers 410, so the sender drops it.
func (c *Client) Send(ctx context.Context, req Request) (int, error) {
	hosts := c.Hosts
	if hosts == nil {
		hosts = Hosts
	}
	host, ok := hosts[req.Env]
	if !ok || !ValidToken(req.Token) {
		return http.StatusBadRequest, errors.New("apns: bad environment or token")
	}
	if !json.Valid(req.Payload) || len(req.Payload) > 4096 {
		return http.StatusBadRequest, errors.New("apns: the payload is not JSON or over 4 KB")
	}
	bearer, err := c.providerToken()
	if err != nil {
		return 0, err
	}
	r, err := http.NewRequestWithContext(ctx, http.MethodPost, host+"/3/device/"+req.Token, bytes.NewReader(req.Payload))
	if err != nil {
		return 0, err
	}
	r.Header.Set("authorization", "bearer "+bearer)
	r.Header.Set("apns-topic", c.Key.Topic)
	r.Header.Set("apns-push-type", "alert")
	r.Header.Set("apns-expiration", strconv.FormatInt(c.now().Add(Expiration).Unix(), 10))
	if req.Urgent {
		r.Header.Set("apns-priority", "10")
	} else {
		r.Header.Set("apns-priority", "5")
	}
	if req.CollapseID != "" && len(req.CollapseID) <= 64 {
		r.Header.Set("apns-collapse-id", req.CollapseID)
	}
	client := c.Client
	if client == nil {
		client = &http.Client{Timeout: 30 * time.Second}
	}
	resp, err := client.Do(r)
	if err != nil {
		return 0, err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 300 {
		_, _ = io.Copy(io.Discard, resp.Body)
		return resp.StatusCode, nil
	}
	var reason struct {
		Reason string `json:"reason"`
	}
	_ = json.NewDecoder(io.LimitReader(resp.Body, 1024)).Decode(&reason)
	switch reason.Reason {
	case "BadDeviceToken", "Unregistered", "DeviceTokenNotForTopic":
		return http.StatusGone, errors.New("apns: " + reason.Reason)
	case "ExpiredProviderToken", "InvalidProviderToken":
		c.mu.Lock()
		c.token = ""
		c.mu.Unlock()
	}
	return resp.StatusCode, errors.New("apns: " + resp.Status + " " + reason.Reason)
}
