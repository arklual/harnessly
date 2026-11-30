package main

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"

	"github.com/ly-solutions/harnessly/internal/connectors"
	"github.com/ly-solutions/harnessly/internal/connectors/mcprecipe"
	"github.com/ly-solutions/harnessly/internal/gate"
	"github.com/ly-solutions/harnessly/internal/mcpconn"
)

// fakeKeyedIssues is an MCP server behind a key with one read-only tool that lists issues; add puts one more.
func fakeKeyedIssues(t *testing.T, key string, rotated ...string) (*httptest.Server, func(issue map[string]any)) {
	t.Helper()
	var mu sync.Mutex
	var issues []map[string]any
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if got := r.Header.Get("Authorization"); got != key && !slices.Contains(rotated, got) {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		var msg struct {
			ID     json.RawMessage `json:"id"`
			Method string          `json:"method"`
		}
		_ = json.NewDecoder(r.Body).Decode(&msg)
		var result any
		switch msg.Method {
		case "initialize":
			result = map[string]any{"protocolVersion": "2025-06-18", "capabilities": map[string]any{"tools": map[string]any{}}, "serverInfo": map[string]any{"name": "issues"}}
		case "notifications/initialized":
			w.WriteHeader(http.StatusAccepted)
			return
		case "tools/list":
			result = map[string]any{"tools": []any{map[string]any{"name": "list_issues", "inputSchema": map[string]any{"type": "object"},
				"annotations": map[string]any{"readOnlyHint": true}}}}
		case "tools/call":
			mu.Lock()
			body, _ := json.Marshal(map[string]any{"issues": issues})
			mu.Unlock()
			result = map[string]any{"content": []any{map[string]any{"type": "text", "text": string(body)}}}
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{"jsonrpc": "2.0", "id": msg.ID, "result": result})
	}))
	t.Cleanup(ts.Close)
	return ts, func(issue map[string]any) { mu.Lock(); issues = append(issues, issue); mu.Unlock() }
}

// The machine's half of a recipe's way (HRN-1808): the connector polls a server signed in with a key through the
// runtime's MCP service, a new thing becomes an event, and its envelope to the hub carries the trigger, its mode and
// the recipe's facts, without the thing's title. The hub's half is TestRecipeEventReachesTheAgent.
func TestRecipePollsASignedInServerToTheHub(t *testing.T) {
	ts, add := fakeKeyedIssues(t, "Bearer tok")
	data := t.TempDir()
	d := deps{DataDir: data, Home: t.TempDir(), CLI: &gate.CLIToken{DataDir: data, Headers: []string{"x-cli-token"}}}
	sf := safeFor(d)
	t.Cleanup(sf.files.Close)
	ctx := context.Background()
	if _, _, err := mcpFor(d).Add(ctx, mcpconn.AddInput{URL: ts.URL + "/mcp", CatalogID: "linear",
		Header: &mcpconn.HeaderInput{Name: "Authorization", Value: "Bearer tok"}}); err != nil {
		t.Fatal(err)
	}
	mcprecipe.Service = recipeMCP(d)
	t.Cleanup(func() { mcprecipe.Service = nil })
	list, err := mcprecipe.Service.List()
	if err != nil || len(list) != 1 {
		t.Fatalf("servers %v %v", list, err)
	}
	memo := json.RawMessage(nil)
	in := connectors.Instance{ID: "c1", Connector: mcprecipe.ID, Config: map[string]string{"server": list[0].Slug,
		"recipe": `{"trigger":"issue.new","tool":"list_issues","items":"issues","id":"id","at":"created","title":"title","mode":"agent","facts":["status"]}`},
		Load: func(v any) error {
			if memo == nil {
				return nil
			}
			return json.Unmarshal(memo, v)
		},
		Store: func(v any) error { b, err := json.Marshal(v); memo = b; return err },
	}
	c, ok := connectors.Lookup(mcprecipe.ID)
	if !ok {
		t.Fatal("no recipe connector")
	}
	src := c.(connectors.Poller)
	add(map[string]any{"id": 1, "created": "2026-11-28T09:00:00Z", "title": "old", "status": "open"})
	if evs, _, err := src.Poll(ctx, in, ""); err != nil || len(evs) != 0 {
		t.Fatalf("first poll: %v %v", evs, err)
	}
	add(map[string]any{"id": 2, "created": "2026-11-28T10:00:00Z", "title": "a secret issue", "status": "open"})
	evs, _, err := src.Poll(ctx, in, "")
	if err != nil || len(evs) != 1 {
		t.Fatalf("second poll: %v %v", evs, err)
	}
	env := connectors.Envelope{Event: evs[0], Connector: mcprecipe.ID, Kind: c.Spec().Kind, Connection: in.ID,
		Fingerprint: mcprecipe.ID + ":c1:" + evs[0].ID}
	source, _, raw := env.HubEvent()
	var got struct {
		Type, Connector, ID string
		Facts               map[string]string
	}
	if err := json.Unmarshal(raw, &got); err != nil {
		t.Fatal(err)
	}
	if source != "feed" || got.Type != mcprecipe.EventItem || got.Connector != mcprecipe.ID || got.ID != "issue.new:2" ||
		got.Facts["trigger"] != "issue.new" || got.Facts["mode"] != "agent" || got.Facts["status"] != "open" {
		t.Fatalf("envelope %s %s", source, raw)
	}
	if strings.Contains(string(raw), "a secret issue") {
		t.Fatalf("the envelope carries the title: %s", raw)
	}
}

func TestTriggerKeepsTheSelectedAccountThroughConfirmationAndPolling(t *testing.T) {
	t.Setenv("RUNTIME_WEB_FEATURES", "unified-connections")
	a, addA := fakeKeyedIssues(t, "Bearer fixture-a", "Bearer fixture-rotated")
	b, addB := fakeKeyedIssues(t, "Bearer fixture-b")
	addA(map[string]any{"id": "a", "title": "First account"})
	addB(map[string]any{"id": "b", "title": "Second account"})
	data := t.TempDir()
	d := deps{DataDir: data, Home: t.TempDir(), CLI: &gate.CLIToken{DataDir: data, Headers: []string{"x-cli-token"}}}
	sf := safeFor(d)
	t.Cleanup(sf.files.Close)
	local := connectors.New(filepath.Join(data, "connectors"), &connSecrets{store: sf.store}, http.DefaultClient)
	connectorsMu.Lock()
	connectorsAll[data] = local // Keep polling under the test's control.
	connectorsMu.Unlock()
	t.Cleanup(func() {
		connectorsMu.Lock()
		delete(connectorsAll, data)
		connectorsMu.Unlock()
	})
	ms := mcpFor(d)
	ctx := context.Background()
	add := func(url, key string) mcpconn.Server {
		t.Helper()
		srv, _, err := ms.Add(ctx, mcpconn.AddInput{URL: url + "/mcp", Name: "Issues", CatalogID: "linear",
			Header: &mcpconn.HeaderInput{Name: "Authorization", Value: key}})
		if err != nil {
			t.Fatal(err)
		}
		return srv
	}
	first, second := add(a.URL, "Bearer fixture-a"), add(b.URL, "Bearer fixture-b")
	ref := mcpconn.RecipeAccountPrefix + first.ID
	const recipe = `{"trigger":"issue.new","tool":"list_issues","items":"issues","id":"id","title":"title"}`
	propose := func() mcpconn.TriggerPlan {
		t.Helper()
		plan, err := triggerPlanner(d)(ctx, ref, json.RawMessage(recipe), false, "", "")
		if err != nil || !strings.Contains(plan.Found, "First account") || strings.Contains(plan.Found, "Second account") {
			t.Fatalf("preview: %q, %v", plan.Found, err)
		}
		return plan
	}
	plan := propose()
	if _, err := ms.Rename(first.ID, "Renamed issues"); err != nil {
		t.Fatal(err)
	}
	if reused, err := ms.Rename(second.ID, first.Slug); err != nil || reused.Slug != first.Slug {
		t.Fatalf("reuse slug: %q, %v", reused.Slug, err)
	}
	if _, err := plan.Save(ctx); err != nil {
		t.Fatal(err)
	}
	list, err := local.List()
	if err != nil || len(list) != 1 || list[0].Config["server"] != ref {
		t.Fatalf("stored account: %v, %v", list, err)
	}

	try := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, "/triggers/try", strings.NewReader(`{"recipe":`+recipe+`}`))
	mcpTriggersRoute(try, req, d, ms, second.ID, "try", func(r *http.Request) (context.Context, context.CancelFunc) {
		return context.WithCancel(r.Context())
	})
	if try.Code != http.StatusOK || !strings.Contains(try.Body.String(), "Second account") || strings.Contains(try.Body.String(), "First account") {
		t.Fatalf("page selected another account: HTTP %d %s", try.Code, try.Body.String())
	}

	changed := propose()
	if _, err := ms.SetHeader(ctx, first.ID, "Authorization", "Bearer fixture-rotated"); err != nil {
		t.Fatal(err)
	}
	if _, err := changed.Save(ctx); !errors.Is(err, mcpconn.ErrAccountChanged) {
		t.Fatalf("confirmation used a replacement credential: %v", err)
	}
	disabled := propose()
	if _, err := ms.SetEnabled(first.ID, false); err != nil {
		t.Fatal(err)
	}
	if _, err := disabled.Save(ctx); !errors.Is(err, mcpconn.ErrAccountChanged) {
		t.Fatalf("confirmation used a disabled account: %v", err)
	}
	if after, err := local.List(); err != nil || len(after) != 1 {
		t.Fatalf("stale confirmations saved extra triggers: %v, %v", after, err)
	}

	c, _ := connectors.Lookup(mcprecipe.ID)
	src := c.(connectors.Poller)
	ctx = mcprecipe.WithMCP(ctx, ms)
	var memo json.RawMessage
	in := connectors.Instance{ID: list[0].ID, Connector: mcprecipe.ID, Config: list[0].Config,
		Load: func(v any) error {
			if memo == nil {
				return nil
			}
			return json.Unmarshal(memo, v)
		},
		Store: func(v any) error { body, err := json.Marshal(v); memo = body; return err }}
	if evs, _, err := src.Poll(ctx, in, ""); err == nil || len(evs) != 0 {
		t.Fatalf("poll with disabled account: %v, %v", evs, err)
	}
	if _, err := ms.SetEnabled(first.ID, true); err != nil {
		t.Fatal(err)
	}
	if evs, _, err := src.Poll(ctx, in, ""); err != nil || len(evs) != 0 {
		t.Fatalf("first poll: %v, %v", evs, err)
	}
	addA(map[string]any{"id": "a2", "title": "New item from first account"})
	addB(map[string]any{"id": "b2", "title": "New item from second account"})
	if evs, _, err := src.Poll(ctx, in, ""); err != nil || len(evs) != 1 || evs[0].ID != "issue.new:a2" {
		t.Fatalf("poll after reuse of the slug: %v, %v", evs, err)
	}
	if err := ms.Remove(first.ID); err != nil {
		t.Fatal(err)
	}
	if evs, _, err := src.Poll(ctx, in, ""); err == nil || len(evs) != 0 {
		t.Fatalf("poll with removed account: %v, %v", evs, err)
	}
}
