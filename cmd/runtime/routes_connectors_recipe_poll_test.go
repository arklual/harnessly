package main

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"

	"github.com/ly-solutions/harnessly/internal/connectors"
	"github.com/ly-solutions/harnessly/internal/connectors/mcprecipe"
	"github.com/ly-solutions/harnessly/internal/gate"
	"github.com/ly-solutions/harnessly/internal/mcpconn"
)

// fakeKeyedIssues is an MCP server behind a key with one read-only tool that lists issues; add puts one more.
func fakeKeyedIssues(t *testing.T, key string) (*httptest.Server, func(issue map[string]any)) {
	t.Helper()
	var mu sync.Mutex
	var issues []map[string]any
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != key {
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
