package main

import (
	"context"
	"encoding/json"
	"strings"
	"testing"

	"github.com/ly-solutions/harnessly/internal/gate"
	"github.com/ly-solutions/harnessly/internal/hubproto"
	"github.com/ly-solutions/harnessly/internal/mcpconn"
)

// HRN-1873: the machine that published its own MCP server answers the hub's calls with it, and only on itself.
func TestPublishedLocalMCPAnswersOnItsOwnMachine(t *testing.T) {
	ctx := context.Background()
	data := t.TempDir()
	d := deps{DataDir: data, Home: t.TempDir(), CLI: &gate.CLIToken{DataDir: data}}
	sf := safeFor(d)
	t.Cleanup(sf.files.Close)
	ts, add := fakeKeyedIssues(t, "Bearer local-fixture")
	add(map[string]any{"id": "one", "title": "Local issue"})
	srv, _, err := mcpFor(d).Add(ctx, mcpconn.AddInput{URL: ts.URL + "/mcp", CatalogID: "linear", Header: &mcpconn.HeaderInput{Value: "Bearer local-fixture"}})
	if err != nil {
		t.Fatal(err)
	}
	if name, ok := localPublishable(d)[[2]string{hubproto.LocalMCP, srv.ID}]; !ok || name != srv.Name {
		t.Fatalf("the server is not offered for publishing: %v", localPublishable(d))
	}
	b := hubproto.Binding{Connection: "conn_local", Kind: "mcp", OnOrigin: true,
		Config: map[string]string{hubproto.ConfigLocal: hubproto.LocalMCP, hubproto.ConfigOriginID: srv.ID}}
	tools, err := localTools(ctx, d, b)
	if err != nil || !hasTool(tools, "list_issues") {
		t.Fatalf("tools %+v, %v", tools, err)
	}
	out, err := callLocal(ctx, d, b, "list_issues", json.RawMessage(`{}`))
	if err != nil || !strings.Contains(string(out), "Local issue") {
		t.Fatalf("call: %s, %v", out, err)
	}
	if _, _, err := managedMaterialize(ctx, b, hubproto.BoundSource{}); err == nil {
		t.Fatal("a published local connection was materialized as a source")
	}
	// Any other machine, or a binding without the id, is refused: the keys are here only.
	b.OnOrigin = false
	if _, err := callLocal(ctx, d, b, "list_issues", nil); err == nil {
		t.Fatal("answered for another machine")
	}
	if _, err := localTools(ctx, d, b); err == nil {
		t.Fatal("listed tools for another machine")
	}
}

func hasTool(tools []hubproto.ConnTool, name string) bool {
	for _, t := range tools {
		if t.Name == name {
			return true
		}
	}
	return false
}
