package main

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync"
	"testing"

	"github.com/ly-solutions/harnessly/internal/apps"
	"github.com/ly-solutions/harnessly/internal/mcpconn"
)

type memSecrets struct {
	mu sync.Mutex
	m  map[string]string
}

func (s *memSecrets) Put(name, value string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.m == nil {
		s.m = map[string]string{}
	}
	s.m[name] = value
	return nil
}
func (s *memSecrets) Reveal(name string) (string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if v, ok := s.m[name]; ok {
		return v, nil
	}
	return "", mcpconn.ErrSignInRequired
}
func (s *memSecrets) Remove(name string) error { return nil }

// fakeLinear is a remote MCP server that takes the one token and answers tools/call with the token's owner.
func fakeLinear(t *testing.T, owners map[string]string) (*httptest.Server, *[]string) {
	t.Helper()
	var mu sync.Mutex
	var calls []string
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		owner, ok := owners[r.Header.Get("Authorization")]
		if !ok {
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
			result = map[string]any{"protocolVersion": "2025-06-18", "capabilities": map[string]any{"tools": map[string]any{}}, "serverInfo": map[string]any{"name": "fake"}}
		case "notifications/initialized":
			w.WriteHeader(http.StatusAccepted)
			return
		case "tools/list":
			result = map[string]any{"tools": []any{}}
		case "tools/call":
			mu.Lock()
			calls = append(calls, owner)
			mu.Unlock()
			result = map[string]any{"content": []any{map[string]any{"type": "text", "text": "hello " + owner}}}
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{"jsonrpc": "2.0", "id": msg.ID, "result": result})
	}))
	t.Cleanup(ts.Close)
	return ts, &calls
}

func signedIn(t *testing.T, ts *httptest.Server, token string) *mcpconn.Service {
	t.Helper()
	ms := mcpconn.New(t.TempDir(), &memSecrets{}, nil)
	if _, _, err := ms.Add(context.Background(), mcpconn.AddInput{URL: ts.URL + "/mcp", CatalogID: "linear",
		Header: &mcpconn.HeaderInput{Name: "Authorization", Value: token}}); err != nil {
		t.Fatal(err)
	}
	return ms
}

func TestViewToolCallGoesThroughThePersonsConnection(t *testing.T) {
	u, _ := url.Parse("http://127.0.0.1")
	apps.SetNetwork(apps.DeployNetwork{Internal: []string{u.Hostname()}})
	t.Cleanup(func() { apps.SetNetwork(apps.DeployNetwork{}) })
	ts, calls := fakeLinear(t, map[string]string{"Bearer tok-sergey": "sergey", "Bearer tok-roma": "roma"})
	decl := apps.MCPServer{Type: "http", Connection: "linear"}

	// Two people, two machines, one app: each goes under their own sign-in.
	sergey, roma := signedIn(t, ts, "Bearer tok-sergey"), signedIn(t, ts, "Bearer tok-roma")
	for _, c := range []struct {
		ms   *mcpconn.Service
		want string
	}{{sergey, "hello sergey"}, {roma, "hello roma"}} {
		raw, err := callConnectionTool(context.Background(), c.ms, decl, "whoami", nil)
		if err != nil || !strings.Contains(string(raw), c.want) {
			t.Fatalf("%s: %s %v", c.want, raw, err)
		}
	}
	if strings.Join(*calls, ",") != "sergey,roma" {
		t.Fatalf("calls: %v", *calls)
	}

	// No connection on this machine: the app waits for it, the call is refused, nothing goes out.
	empty := mcpconn.New(t.TempDir(), &memSecrets{}, nil)
	_, err := callConnectionTool(context.Background(), empty, decl, "whoami", nil)
	var be *apps.BridgeError
	if !errors.As(err, &be) || be.Message != apps.ToolRefused || !strings.Contains(be.Detail, "waits for a connection") {
		t.Fatalf("want a refusal that waits for the connection: %v", err)
	}
	if got := waitingConnectionsOf(empty, []string{"linear", "asana"}); strings.Join(got, ",") != "linear,asana" {
		t.Fatalf("waiting: %v", got)
	}
	if got := waitingConnectionsOf(sergey, []string{"linear"}); len(got) != 0 {
		t.Fatalf("signed in, nothing to wait for: %v", got)
	}
}
