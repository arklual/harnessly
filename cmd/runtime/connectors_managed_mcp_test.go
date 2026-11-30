package main

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/ly-solutions/harnessly/internal/connectors"
	"github.com/ly-solutions/harnessly/internal/connectors/mcprecipe"
	"github.com/ly-solutions/harnessly/internal/gate"
	"github.com/ly-solutions/harnessly/internal/hubproto"
	"github.com/ly-solutions/harnessly/internal/mcpconn"
)

func TestManagedMCPAccountsAtOneEndpoint(t *testing.T) {
	const (
		local   = "local-fixture-value"
		first   = "first-fixture-value"
		second  = "second-fixture-value"
		rotated = "rotated-fixture-value"
	)
	var sentUpdates atomic.Int32
	endpoint := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		key := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
		account := map[string]string{local: "Local", first: "First", second: "Second", rotated: "Rotated"}[key]
		if account == "" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		var msg struct {
			ID     json.RawMessage       `json:"id"`
			Method string                `json:"method"`
			Params struct{ Name string } `json:"params"`
		}
		if err := json.NewDecoder(r.Body).Decode(&msg); err != nil {
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		var result any
		switch msg.Method {
		case "initialize":
			result = map[string]any{"protocolVersion": "2025-06-18", "capabilities": map[string]any{}, "serverInfo": map[string]string{"name": "Issues"}}
		case "notifications/initialized":
			w.WriteHeader(http.StatusAccepted)
			return
		case "tools/list":
			result = map[string]any{"tools": []map[string]any{{"name": "list_issues", "description": account, "annotations": map[string]bool{"readOnlyHint": true}}}}
		case "tools/call":
			if msg.Params.Name == "update_issue" {
				sentUpdates.Add(1)
				w.WriteHeader(http.StatusServiceUnavailable)
				return
			}
			result = map[string]any{"structuredContent": map[string]any{"issues": []map[string]string{{"id": "1", "title": account}}, "key": key}}
		default:
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{"jsonrpc": "2.0", "result": result, "id": msg.ID})
	}))
	t.Cleanup(endpoint.Close)

	ctx := context.Background()
	data := t.TempDir()
	d := deps{DataDir: data, Home: t.TempDir(), CLI: &gate.CLIToken{DataDir: data}}
	t.Cleanup(safeFor(d).files.Close)
	svc := mcpFor(d)
	addr := endpoint.URL + "/mcp"
	original, _, err := svc.Add(ctx, mcpconn.AddInput{URL: addr, CatalogID: "linear", Header: &mcpconn.HeaderInput{Value: "Bearer " + local}})
	if err != nil {
		t.Fatal(err)
	}
	keys := map[string]string{"conn_first": first, "conn_second": second}
	read := func(_ context.Context, b hubproto.Binding) (map[string]string, error) {
		key := keys[b.Connection]
		if key == "" {
			return nil, errors.New("no longer held")
		}
		return map[string]string{"kind": hubproto.AuthBearer, "value": key}, nil
	}
	bindings := map[string]hubproto.Binding{}
	remotes := map[string]*mcpconn.BoundRemote{}
	for id := range keys {
		b := hubproto.Binding{Connection: id, Kind: "mcp", Name: "Issues", Auth: &hubproto.ConnAuth{Kind: hubproto.AuthBearer}, Config: map[string]string{"url": addr}}
		remote, err := boundMCP(d, read, b)
		if err != nil {
			t.Fatal(err)
		}
		bindings[id], remotes[id] = b, remote
	}
	for id, account := range map[string]string{"conn_first": "First", "conn_second": "Second"} {
		tools, err := remotes[id].ToolSpecs(ctx, id)
		if err != nil || len(tools) != 1 || tools[0].Description != account {
			t.Fatalf("tools for %s: %v, %v", id, tools, err)
		}
		raw, err := remotes[id].CallTool(ctx, id, "list_issues", nil)
		if err != nil || !strings.Contains(string(raw), account) || strings.Contains(string(raw), keys[id]) {
			t.Fatalf("call for %s returned wrong account or an unredacted answer (%v)", id, err)
		}
	}
	const id = "conn_first"
	remote := remotes[id]
	if _, err := remote.CallTool(ctx, "conn_second", "list_issues", nil); !errors.Is(err, mcpconn.ErrNotFound) {
		t.Fatalf("bound caller accepted a different ID: %v", err)
	}
	if _, err := remote.CallTool(ctx, id, "update_issue", nil); err == nil || sentUpdates.Load() != 1 {
		t.Fatalf("an uncertain update must not be replayed: sent=%d, err=%v", sentUpdates.Load(), err)
	}

	keys[id] = rotated
	b := bindings[id]
	kind, cfg, err := managedMaterialize(ctx, b, hubproto.BoundSource{Spec: json.RawMessage(`{"config":{"server":"different-local-id"},"recipe":{"trigger":"issue.new","tool":"list_issues","items":"issues","id":"id","title":"title"}}`)})
	if err != nil || cfg["server"] != id {
		t.Fatalf("recipe is not pinned: %v, %v", cfg, err)
	}
	connector, ok := connectors.Lookup(kind)
	if !ok {
		t.Fatal("recipe connector not registered")
	}
	in := connectors.Instance{ID: id, Config: cfg}
	got, err := connector.Check(mcprecipe.WithMCP(ctx, remote), in)
	if err != nil || !strings.Contains(got.Label, "Rotated") {
		t.Fatalf("recipe did not use the new credential of its binding: %v, %v", got, err)
	}
	delete(keys, id)
	if _, err := remote.CallTool(ctx, id, "list_issues", nil); err == nil {
		t.Fatal("revoked key used from a local cache")
	}
	if _, err := connector.Check(mcprecipe.WithMCP(ctx, remote), in); err == nil {
		t.Fatal("recipe ignored loss of access")
	}
	list, err := svc.List()
	if err != nil || len(list) != 1 || list[0].ID != original.ID {
		t.Fatalf("managed accounts modified the local inventory: %v", err)
	}
	raw, err := svc.CallTool(ctx, original.ID, "list_issues", nil)
	if err != nil || !strings.Contains(string(raw), "Local") {
		t.Fatalf("local account changed: %v", err)
	}
}
