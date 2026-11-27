package eventbus

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/ly-solutions/harnessly/internal/hub/auth"
	"github.com/ly-solutions/harnessly/internal/hub/config"
	"github.com/ly-solutions/harnessly/internal/hub/httpx"
	"github.com/ly-solutions/harnessly/internal/hub/ratelimit"
	"github.com/ly-solutions/harnessly/internal/hub/store"
)

// emitEnv is the bus mounted with a real auth service: POST /events goes the way a system's request goes.
type emitEnv struct {
	t   *testing.T
	b   *Bus
	clk *clock
	au  *auth.Service
	mux http.Handler
	ann *auth.Principal
}

type allOn struct{}

func (allOn) On(context.Context, string, string, string) bool { return true }

func newEmitEnv(t *testing.T) *emitEnv {
	t.Helper()
	b, clk := newBus(t)
	cfg, err := config.Load(func(k string) (string, bool) {
		v, ok := map[string]string{"HUB_PUBLIC_URL": "http://127.0.0.1:1", "HUB_DATA_DIR": t.TempDir(), "HUB_PASSKEY": "off"}[k]
		return v, ok
	})
	if err != nil {
		t.Fatal(err)
	}
	au, err := auth.New(auth.Deps{Config: cfg, DB: b.db, Limiter: ratelimit.New().WithClock(clk.now), Log: slog.New(slog.NewTextHandler(io.Discard, nil)), Now: clk.now})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	for _, id := range []string{"ann", "bob"} {
		u := store.User{ID: id, Email: id + "@example.com", Name: id}
		if err := b.db.S().CreateUser(ctx, &u); err != nil {
			t.Fatal(err)
		}
	}
	mux := http.NewServeMux()
	b.Mount(mux, "/api/platform", au)
	return &emitEnv{t: t, b: b, clk: clk, au: au, mux: au.CSRF(mux), ann: &auth.Principal{User: store.User{ID: "ann", Name: "ann"}}}
}

// token issues an emit token for a person as the page /events does.
func (e *emitEnv) token(user string) string {
	e.t.Helper()
	r := httptest.NewRequest(http.MethodPost, "/api/platform/events/tokens", nil)
	tok, _, err := e.au.IssueEmitToken(r, &auth.Principal{User: store.User{ID: user}}, "Деплой")
	if err != nil {
		e.t.Fatal(err)
	}
	return tok
}

// rawToken stores a personal token with other scopes, as an app's connection request would.
func (e *emitEnv) rawToken(user, scopes string) string {
	e.t.Helper()
	tok := auth.TokenPrefix + store.RandomBase32(20)
	now := e.clk.now()
	if err := e.b.db.S().CreateAPIToken(context.Background(), store.APIToken{ID: store.NewID(), UserID: user, TokenHash: store.HashToken(tok),
		Client: "app", Scopes: scopes, CreatedAt: now, LastUsedAt: now, ExpiresAt: now.Add(time.Hour)}); err != nil {
		e.t.Fatal(err)
	}
	return tok
}

func (e *emitEnv) post(token string, body any) (int, map[string]any, http.Header) {
	e.t.Helper()
	var raw []byte
	switch v := body.(type) {
	case string:
		raw = []byte(v)
	default:
		raw, _ = json.Marshal(v)
	}
	r := httptest.NewRequest(http.MethodPost, "/api/platform/events", bytes.NewReader(raw))
	r.Header.Set("Content-Type", "application/json")
	if token != "" {
		r.Header.Set("Authorization", "Bearer "+token)
	}
	w := httptest.NewRecorder()
	e.mux.ServeHTTP(w, r)
	out := map[string]any{}
	_ = json.Unmarshal(w.Body.Bytes(), &out)
	return w.Code, out, w.Header()
}

func deploy(id string, facts map[string]any) map[string]any {
	return map[string]any{"id": id, "type": "deploy.finished", "source": "api:ci", "occurred_at": "2026-11-21T08:30:00Z",
		"title": "Выкатили 1.2.3 в прод", "url": "https://ci.example.com/run/1", "facts": facts}
}

// Without a token, with a wrong one, with a session or with a token of another scope the answer is 401 or 403 and
// says nothing more; the event is the token's person's, whatever the body claims.
func TestEmitAuth(t *testing.T) {
	e := newEmitEnv(t)
	e.au.SetSwitches(allOn{}) // so that the other tokens are alive and refused by their scope, not by the switch
	body := deploy("r1", map[string]any{"env": "prod"})
	for _, c := range []struct {
		name, token string
		want        int
	}{
		{"no token", "", http.StatusUnauthorized},
		{"not ours", auth.TokenPrefix + "nonsense", http.StatusUnauthorized},
		{"a reader of the journal", e.rawToken("ann", auth.ScopeEvents), http.StatusForbidden},
		{"a client app", e.rawToken("ann", "read prompt"), http.StatusForbidden},
	} {
		code, out, _ := e.post(c.token, body)
		if code != c.want {
			t.Errorf("%s: %d %v, want %d", c.name, code, out, c.want)
		}
		if out["details"] != nil || strings.Contains(strings.ToLower(out["message"].(string)), "scope") {
			t.Errorf("%s: the refusal says too much: %v", c.name, out)
		}
	}
	// A session cookie is not a way in: only a token emits.
	r := httptest.NewRequest(http.MethodPost, "/api/platform/events", strings.NewReader(`{}`))
	r.Header.Set("Content-Type", "application/json")
	r.AddCookie(&http.Cookie{Name: "hub_session", Value: "whatever"})
	w := httptest.NewRecorder()
	e.mux.ServeHTTP(w, r)
	if w.Code != http.StatusUnauthorized {
		t.Fatalf("a session: %d", w.Code)
	}

	// The emit token works without the client API's switch, and reads nothing.
	e.au.SetSwitches(nil)
	tok := e.token("ann")
	code, out, _ := e.post(tok, body)
	if code != http.StatusCreated || out["state"] != "created" {
		t.Fatalf("emit: %d %v", code, out)
	}
	r = httptest.NewRequest(http.MethodGet, "/api/platform/events", nil)
	r.Header.Set("Authorization", "Bearer "+tok)
	w = httptest.NewRecorder()
	e.mux.ServeHTTP(w, r)
	if w.Code != http.StatusForbidden {
		t.Fatalf("an emit token read the journal: %d", w.Code)
	}

	// An owner in the body is no field of the envelope.
	withOwner := deploy("r2", nil)
	withOwner["owner"] = "bob"
	if code, out, _ := e.post(tok, withOwner); code != http.StatusBadRequest {
		t.Fatalf("owner in the body: %d %v", code, out)
	}
	evs, _ := e.b.List(context.Background(), Query{All: true})
	if len(evs) != 1 || evs[0].Owner != "ann" || evs[0].Source != "api:ci" || evs[0].Visibility != VisTeam ||
		len(evs[0].Via) != 1 || evs[0].Via[0] != ViaSDK || evs[0].Facts["env"] != "prod" || evs[0].Ext != "r1" {
		t.Fatalf("journal: %+v", evs)
	}
	if !evs[0].At.Equal(time.Date(2026, 11, 21, 8, 30, 0, 0, time.UTC)) {
		t.Fatalf("occurred_at: %v", evs[0].At)
	}

	// A revoked token stops at once.
	ts, _ := e.b.db.S().UserAPITokens(context.Background(), "ann", e.clk.now())
	for _, x := range ts {
		if _, err := e.b.db.S().RevokeAPIToken(context.Background(), "ann", x.ID, e.clk.now()); err != nil {
			t.Fatal(err)
		}
	}
	if code, _, _ := e.post(tok, deploy("r3", nil)); code != http.StatusUnauthorized {
		t.Fatalf("a revoked token: %d", code)
	}
}

// The source of an event sent by API is always api:<name>: it never passes for a connector, a webhook or the hub. The
// envelope keeps no text: a title is dropped, a long fact or an unknown field (body, text) is refused.
func TestEmitEnvelope(t *testing.T) {
	e := newEmitEnv(t)
	tok := e.token("ann")
	for _, c := range []struct {
		name  string
		patch func(map[string]any)
		field string
	}{
		{"a connector's source", func(m map[string]any) { m["source"] = "connector:telegram" }, "source"},
		{"a webhook's source", func(m map[string]any) { m["source"] = "webhook:gitlab" }, "source"},
		{"a bare source", func(m map[string]any) { m["source"] = "telegram-account" }, "source"},
		{"the hub's own", func(m map[string]any) { m["source"] = "harnessly" }, "source"},
		{"no id", func(m map[string]any) { delete(m, "id") }, "id"},
		{"a bad type", func(m map[string]any) { m["type"] = "Deploy" }, "type"},
		{"a bad time", func(m map[string]any) { m["occurred_at"] = "вчера" }, "occurred_at"},
		{"a long fact", func(m map[string]any) { m["facts"] = map[string]any{"log": strings.Repeat("x", 201)} }, "facts.log"},
		{"a number fact", func(m map[string]any) { m["facts"] = map[string]any{"n": 3} }, "facts.n"},
		{"a text body", func(m map[string]any) { m["body"] = "весь лог сборки" }, "body"},
	} {
		m := deploy("x-"+c.name, nil)
		c.patch(m)
		code, out, _ := e.post(tok, m)
		fields, _ := out["details"].(map[string]any)["fields"].([]any)
		found := false
		for _, f := range fields {
			if f.(map[string]any)["field"] == c.field {
				found = true
			}
		}
		if code != http.StatusBadRequest || !found {
			t.Errorf("%s: %d %v", c.name, code, out)
		}
	}
	if code, out, _ := e.post(tok, `{"id": "big", "type": "deploy.finished", "source": "api:ci", "title": "`+strings.Repeat("я", int(EmitBody))+`"}`); code != http.StatusRequestEntityTooLarge {
		t.Fatalf("64 KiB: %d %v", code, out)
	}
	if evs, _ := e.b.List(context.Background(), Query{All: true}); len(evs) != 0 {
		t.Fatalf("a refused event was journaled: %+v", evs)
	}
}

// The same id of the same source twice is one event: the second answer is 200 with the event already written.
func TestEmitIdempotent(t *testing.T) {
	e := newEmitEnv(t)
	tok := e.token("ann")
	code, first, _ := e.post(tok, deploy("run-7", map[string]any{"env": "prod"}))
	if code != http.StatusCreated {
		t.Fatalf("first: %d %v", code, first)
	}
	code, again, _ := e.post(tok, deploy("run-7", map[string]any{"env": "stage"}))
	if code != http.StatusOK || again["state"] != "duplicate" || again["seq"] != first["seq"] || again["id"] != first["id"] {
		t.Fatalf("again: %d %v vs %v", code, again, first)
	}
	evs, _ := e.b.List(context.Background(), Query{All: true})
	if len(evs) != 1 || evs[0].Facts["env"] != "prod" {
		t.Fatalf("journal: %+v", evs)
	}
	// Another person's system with the same id is another event, theirs.
	if code, _, _ := e.post(e.token("bob"), deploy("run-7", nil)); code != http.StatusCreated {
		t.Fatalf("bob: %d", code)
	}
}

// A token sends at most EmitPerMinute events a minute; then 429 with Retry-After, and the next minute it goes on.
func TestEmitRate(t *testing.T) {
	e := newEmitEnv(t)
	old := EmitPerMinute
	EmitPerMinute = 3
	t.Cleanup(func() { EmitPerMinute = old })
	tok, other := e.token("ann"), e.token("ann")
	for i := range 3 {
		if code, out, _ := e.post(tok, deploy("same", nil)); code >= 300 {
			t.Fatalf("%d: %d %v", i, code, out)
		}
	}
	code, _, h := e.post(tok, deploy("same", nil))
	if code != http.StatusTooManyRequests || h.Get("Retry-After") == "" {
		t.Fatalf("over the rate: %d %v", code, h)
	}
	if code, _, _ := e.post(other, deploy("o1", nil)); code != http.StatusCreated {
		t.Fatalf("another token has its own rate: %d", code)
	}
	e.clk.add(time.Minute + time.Second)
	if code, _, _ := e.post(tok, deploy("later", nil)); code != http.StatusCreated {
		t.Fatalf("a minute later: %d", code)
	}
}

// A kind declared with a schema has its facts checked, with the list of what is wrong; an undeclared kind is taken as
// it comes; the schema refuses keywords the hub would not check.
func TestEmitSchema(t *testing.T) {
	e := newEmitEnv(t)
	tok := e.token("ann")
	put := func(body string) (int, map[string]any) {
		r := httptest.NewRequest(http.MethodPut, "/api/platform/events/types", strings.NewReader(body))
		w := httptest.NewRecorder()
		err := e.b.putType(w, r, e.ann)
		if he, ok := err.(*httpx.Error); ok {
			return he.Status, he.Details
		}
		if err != nil {
			t.Fatal(err)
		}
		return w.Code, nil
	}
	schema := `{"type": "object", "required": ["env", "version"], "additionalProperties": false, "properties": {
		"env": {"enum": ["prod", "stage"]}, "version": {"pattern": "^\\d+\\.\\d+\\.\\d+$"}, "took": {"type": "integer"}}}`
	if code, out := put(`{"source": "api:ci", "type": "deploy.finished", "schema": ` + schema + `}`); code != http.StatusNoContent {
		t.Fatalf("declare: %d %v", code, out)
	}
	if code, _ := put(`{"source": "api:ci", "type": "deploy.failed", "schema": {"properties": {"n": {"type": "array"}}}}`); code != http.StatusBadRequest {
		t.Fatalf("an array fact: %d", code)
	}
	if code, _ := put(`{"source": "api:ci", "type": "deploy.failed", "schema": {"oneOf": []}}`); code != http.StatusBadRequest {
		t.Fatalf("an unchecked keyword: %d", code)
	}
	if code, _ := put(`{"source": "connector:x", "type": "deploy.failed"}`); code != http.StatusBadRequest {
		t.Fatalf("a connector's source: %d", code)
	}
	code, out, _ := e.post(tok, deploy("bad", map[string]any{"env": "dev", "took": "fast", "extra": "1"}))
	if code != http.StatusBadRequest || out["error"] != "invalid_facts" {
		t.Fatalf("bad facts: %d %v", code, out)
	}
	got := []string{}
	for _, f := range out["details"].(map[string]any)["fields"].([]any) {
		got = append(got, f.(map[string]any)["field"].(string))
	}
	if strings.Join(got, ",") != "facts.version,facts.env,facts.extra,facts.took" {
		t.Fatalf("fields: %v", got)
	}
	if code, out, _ := e.post(tok, deploy("good", map[string]any{"env": "prod", "version": "1.2.3", "took": "42"})); code != http.StatusCreated {
		t.Fatalf("good facts: %d %v", code, out)
	}
	// Another type of the same system is not declared: anything goes.
	other := deploy("free", map[string]any{"anything": "yes"})
	other["type"] = "deploy.started"
	if code, out, _ := e.post(tok, other); code != http.StatusCreated {
		t.Fatalf("an undeclared kind: %d %v", code, out)
	}
	ts, _ := e.b.EventTypes(context.Background(), "ann")
	if len(ts) != 1 || ts[0].Type != "deploy.finished" || len(ts[0].Schema) == 0 {
		t.Fatalf("types: %+v", ts)
	}
	if bobs, _ := e.b.EventTypes(context.Background(), "bob"); len(bobs) != 0 {
		t.Fatalf("bob sees ann's types: %+v", bobs)
	}
	// A token may not declare.
	tp := &auth.Principal{User: e.ann.User, Token: &store.APIToken{Scopes: auth.ScopeEvents}}
	if err := e.b.putType(httptest.NewRecorder(), httptest.NewRequest(http.MethodPut, "/", strings.NewReader(`{"source":"api:ci","type":"a.b"}`)), tp); err != errScope {
		t.Fatalf("a token declared: %v", err)
	}
}

// The kind sent by API is a trigger of the catalog from its first event, and its mode works: off drops the event.
func TestEmitCatalogAndRules(t *testing.T) {
	e := newEmitEnv(t)
	tok := e.token("ann")
	var told []Event
	e.b.OnEmit(func(_ context.Context, ev Event) int { told = append(told, ev); return 1 })
	code, out, _ := e.post(tok, deploy("a", map[string]any{"env": "prod"}))
	if code != http.StatusCreated || out["rules"] != float64(1) {
		t.Fatalf("emit: %d %v", code, out)
	}
	ts, _ := e.b.Triggers(context.Background(), "ann")
	if len(ts) != 1 || ts[0].Source != "api:ci" || ts[0].Type != "deploy.finished" || ts[0].Mode != ModeDigest || ts[0].Seen != 1 {
		t.Fatalf("catalog: %+v", ts)
	}
	if len(told) != 1 || told[0].Facts["env"] != "prod" {
		t.Fatalf("rules told: %+v", told)
	}
	e.post(tok, deploy("a", nil)) // a repeat tells nobody
	if len(told) != 1 {
		t.Fatalf("a repeat reached the rules: %d", len(told))
	}
	if err := e.b.SetMode(context.Background(), "ann", Trigger{Source: "api:ci", Type: "deploy.finished", Mode: ModeOff}); err != nil {
		t.Fatal(err)
	}
	if code, out, _ := e.post(tok, deploy("b", nil)); code != http.StatusAccepted || out["state"] != "off" {
		t.Fatalf("off: %d %v", code, out)
	}
	if len(told) != 1 {
		t.Fatal("an event of a trigger switched off reached the rules")
	}
}
