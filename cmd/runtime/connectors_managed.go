package main

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/ly-solutions/harnessly/internal/agent"
	"github.com/ly-solutions/harnessly/internal/connectors"
	"github.com/ly-solutions/harnessly/internal/connectors/mcprecipe"
	"github.com/ly-solutions/harnessly/internal/egress"
	"github.com/ly-solutions/harnessly/internal/gate"
	"github.com/ly-solutions/harnessly/internal/hubproto"
	"github.com/ly-solutions/harnessly/internal/mcpconn"
	"github.com/ly-solutions/harnessly/internal/sameorigin"
)

// The connections the hub keeps and binds to this machine (HRN-1822, docs/hub/sources.md): the machine agent passes the
// hub's conn.bind, conn.unbind and conn.sync here, and the connectors' managed path sends its batches back through the
// agent. A connection that is not managed is untouched by all of it.

// startManaged wires the managed path of the runtime's connectors: batches through the machine agent, the MCP server a
// recipe of an MCP connection calls made on this machine, the keys of held connections from the hub's safe, and the
// tools and calls of held MCP connections for the agents of other machines (stage 2).
func startManaged(d deps, s *connectors.Service, header string) {
	m := s.Managed()
	m.Hub = agent.LocalSources{DataDir: d.DataDir, TokenHeader: header}
	safe := agent.LocalSafe{DataDir: d.DataDir, TokenHeader: header}
	m.ConnSecret = safe.ConnSecret
	m.ConnField = safe.ConnField
	m.Materialize = managedMaterialize(d, safe)
	m.Caller = func(ctx context.Context, b hubproto.Binding, tool string, args json.RawMessage) (json.RawMessage, error) {
		if b.Kind != "mcp" {
			return nil, &connectors.Said{Message: "this connection has no tools to call"}
		}
		id, err := managedServer(ctx, d, safe, b)
		if err != nil {
			return nil, err
		}
		return mcpFor(d).CallTool(ctx, id, tool, args)
	}
	m.ListTools = func(ctx context.Context, b hubproto.Binding) ([]hubproto.ConnTool, error) {
		if b.Kind != "mcp" {
			return nil, nil
		}
		id, err := managedServer(ctx, d, safe, b)
		if err != nil {
			return nil, err
		}
		specs, err := mcpFor(d).ToolSpecs(ctx, id)
		if err != nil {
			return nil, err
		}
		out := make([]hubproto.ConnTool, 0, len(specs))
		for _, t := range specs {
			ct := hubproto.ConnTool{Name: t.Name, Description: t.Description, InputSchema: t.InputSchema}
			if t.Annotations != nil {
				ct.Annotations, _ = json.Marshal(t.Annotations)
			}
			out = append(out, ct)
		}
		return out, nil
	}
	// The hub's OAuth requests through this machine go with its network: the company's proxy, CA and client
	// certificate (internal/egress), around the managed path's own resolution and checks.
	m.OAuthNet = func(dial func(ctx context.Context, network, addr string) (net.Conn, error)) *http.Transport {
		p := egress.Current()
		return &http.Transport{Proxy: p.ProxyFunc(), TLSClientConfig: p.TLSConfig(), DialContext: dial, TLSHandshakeTimeout: 10 * time.Second,
			ResponseHeaderTimeout: hubproto.OAuthTimeout}
	}
	m.Start(context.Background())
}

// oauthAllow is this machine's list of hosts the hub's OAuth requests may go to: the hosts its administrator put in
// the local policy (admin, private addresses allowed), of the connections made here (private allowed: they are this
// machine's own), and of the catalog.
func oauthAllow(d deps, admin []string) connectors.OAuthAllow {
	a := connectors.OAuthAllow{Private: append([]string{}, admin...)}
	host := func(raw string) string {
		u, err := url.Parse(raw)
		if err != nil || u.Hostname() == "" {
			return ""
		}
		if u.Port() != "" && u.Port() != "443" {
			return net.JoinHostPort(u.Hostname(), u.Port())
		}
		return u.Hostname()
	}
	svc := mcpFor(d)
	if servers, err := svc.List(); err == nil {
		for _, srv := range servers {
			if h := host(srv.URL); h != "" {
				a.Private = append(a.Private, h)
			}
		}
	}
	for _, e := range svc.Catalog() {
		if h := host(e.URL); h != "" {
			a.Hosts = append(a.Hosts, h)
		}
	}
	return a
}

// managedHeader is the header a held MCP connection signs in with: its key read from the hub's safe now (nil without
// keys).
func managedHeader(ctx context.Context, safe agent.LocalSafe, b hubproto.Binding) (*mcpconn.HeaderInput, error) {
	if b.Auth == nil || b.Auth.Kind == hubproto.AuthNone {
		return nil, nil
	}
	data, err := safe.ConnSecret(ctx, b.Connection)
	if err != nil {
		return nil, err
	}
	value := data["value"]
	if value == "" {
		return nil, errors.New("the hub gave no key for the connection")
	}
	switch b.Auth.Kind {
	case hubproto.AuthBearer, hubproto.AuthOAuth2Code:
		if b.Auth.Kind == hubproto.AuthOAuth2Code {
			oauthExpiry.note(b.Connection, data["expires"])
		}
		return &mcpconn.HeaderInput{Name: "Authorization", Value: "Bearer " + value}, nil
	case hubproto.AuthHeader:
		name := data["header"]
		if name == "" {
			name = b.Auth.Header
		}
		return &mcpconn.HeaderInput{Name: name, Value: value}, nil
	}
	return nil, fmt.Errorf("auth %q is not run on this machine yet", b.Auth.Kind)
}

// oauthExpiry remembers when the hub's access token of each held OAuth connection ends.
var oauthExpiry = &expiries{at: map[string]time.Time{}}

type expiries struct {
	mu sync.Mutex
	at map[string]time.Time
}

func (e *expiries) note(connection, ms string) {
	n, _ := strconv.ParseInt(ms, 10, 64)
	e.mu.Lock()
	defer e.mu.Unlock()
	if n <= 0 {
		e.at[connection] = time.Now().Add(10 * time.Minute) // no expiry said: asked again now and then
		return
	}
	e.at[connection] = time.UnixMilli(n)
}

// due says the token is unknown here or ends within two minutes.
func (e *expiries) due(connection string) bool {
	e.mu.Lock()
	defer e.mu.Unlock()
	at, ok := e.at[connection]
	return !ok || time.Until(at) < 2*time.Minute
}

// managedServer is this machine's MCP server of a held MCP connection (its config's url): the one connected already, or
// one added now, signed in with the key from the hub's safe when the connection has one.
func managedServer(ctx context.Context, d deps, safe agent.LocalSafe, b hubproto.Binding) (string, error) {
	addr := b.Config["url"]
	if addr == "" {
		return "", errors.New("the MCP connection has no address")
	}
	svc := mcpFor(d)
	list, err := svc.List()
	if err != nil {
		return "", err
	}
	for _, srv := range list {
		if srv.URL == addr && srv.Owner == "" {
			if b.Auth != nil && b.Auth.Kind == hubproto.AuthOAuth2Code && oauthExpiry.due(b.Connection) {
				// The hub's access token ends soon: the hub refreshes it, this server takes the new one.
				header, err := managedHeader(ctx, safe, b)
				if err != nil {
					return "", err
				}
				if _, err := svc.SetHeader(ctx, srv.ID, header.Name, header.Value); err != nil {
					return "", err
				}
			}
			return srv.ID, nil
		}
	}
	header, err := managedHeader(ctx, safe, b)
	if err != nil {
		return "", err
	}
	srv, start, err := svc.Add(ctx, mcpconn.AddInput{URL: addr, Name: b.Name, Header: header})
	if err != nil {
		return "", err
	}
	if start != nil {
		_ = svc.Remove(srv.ID)
		if header != nil {
			return "", errors.New("the MCP server did not take the connection's key")
		}
		return "", errors.New("the MCP server asks to sign in: OAuth of a managed connection is not run yet")
	}
	return srv.ID, nil
}

// managedMaterialize makes what a managed source runs with: a connection of kind connector as its spec says; an MCP
// connection (its config's url) as the recipe connector over this machine's MCP server of that address.
func managedMaterialize(d deps, safe agent.LocalSafe) connectors.Materialize {
	return func(ctx context.Context, b hubproto.Binding, src hubproto.BoundSource) (string, map[string]string, error) {
		if b.Kind != "mcp" {
			return connectors.DefaultMaterialize(ctx, b, src)
		}
		var spec connectors.SourceSpec
		if err := json.Unmarshal(src.Spec, &spec); err != nil || len(spec.Recipe) == 0 {
			return "", nil, errors.New("the source of an MCP connection is a recipe")
		}
		id, err := managedServer(ctx, d, safe, b)
		if err != nil {
			return "", nil, err
		}
		cfg := map[string]string{"server": id, "recipe": string(spec.Recipe)}
		for k, v := range spec.Config {
			if k != "server" && k != "recipe" {
				cfg[k] = v
			}
		}
		return mcprecipe.ID, cfg, nil
	}
}

// managedRoutes is POST <platform>/connectors-managed {op, params} from the machine agent: conn.bind, conn.unbind or
// conn.sync of the hub.
func managedRoutes(d deps) []gate.Route {
	handle := func(w http.ResponseWriter, r *http.Request) {
		if sameorigin.Refuse(w, r) {
			return
		}
		if !d.SessionOK(r) {
			secretJSON(w, http.StatusUnauthorized, map[string]string{"error": "Unauthorized"})
			return
		}
		if r.Method != http.MethodPost {
			secretJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method-not-allowed"})
			return
		}
		var in struct {
			Op     string          `json:"op"`
			Params json.RawMessage `json:"params"`
			Allow  []string        `json:"allow"`
		}
		raw, err := io.ReadAll(io.LimitReader(r.Body, hubproto.MaxSourcesBody))
		if err != nil || json.Unmarshal(raw, &in) != nil {
			secretJSON(w, http.StatusBadRequest, map[string]string{"error": "bad-request"})
			return
		}
		m := connectorsFor(d).Managed()
		switch in.Op {
		case hubproto.OpConnBind:
			var b hubproto.Binding
			if json.Unmarshal(in.Params, &b) != nil || b.Connection == "" {
				secretJSON(w, http.StatusBadRequest, map[string]string{"error": "bad-binding"})
				return
			}
			m.Bind(b)
		case hubproto.OpConnUnbind:
			var u hubproto.ConnUnbind
			if json.Unmarshal(in.Params, &u) != nil {
				secretJSON(w, http.StatusBadRequest, map[string]string{"error": "bad-request"})
				return
			}
			m.Unbind(u)
		case hubproto.OpConnCall:
			var c hubproto.ConnCall
			if json.Unmarshal(in.Params, &c) != nil || c.Connection == "" {
				secretJSON(w, http.StatusBadRequest, map[string]string{"error": "bad-call"})
				return
			}
			secretJSON(w, http.StatusOK, m.Call(r.Context(), c))
			return
		case hubproto.OpConnHook:
			var hd hubproto.HookDelivery
			if json.Unmarshal(in.Params, &hd) != nil || hd.Connection == "" {
				secretJSON(w, http.StatusBadRequest, map[string]string{"error": "bad-hook"})
				return
			}
			secretJSON(w, http.StatusOK, m.Hook(r.Context(), hd))
			return
		case hubproto.OpConnSpool:
			m.SpoolNudge()
		case hubproto.OpOAuthRefresh:
			var p hubproto.OAuthPost
			if json.Unmarshal(in.Params, &p) != nil {
				secretJSON(w, http.StatusBadRequest, map[string]string{"error": "bad-request"})
				return
			}
			secretJSON(w, http.StatusOK, m.OAuth(r.Context(), p, oauthAllow(d, in.Allow)))
			return
		case hubproto.OpOAuthAbort:
			var a hubproto.OAuthAbort
			if json.Unmarshal(in.Params, &a) != nil {
				secretJSON(w, http.StatusBadRequest, map[string]string{"error": "bad-request"})
				return
			}
			m.OAuthAbort(a)
		case hubproto.OpConnSync:
			var l hubproto.BindingList
			if json.Unmarshal(in.Params, &l) != nil {
				secretJSON(w, http.StatusBadRequest, map[string]string{"error": "bad-list"})
				return
			}
			m.Sync(&l)
		default:
			secretJSON(w, http.StatusBadRequest, map[string]string{"error": "unknown-op"})
			return
		}
		secretJSON(w, http.StatusOK, map[string]bool{"ok": true})
	}
	// The answer of a call too large for a frame, for the hub through a tunnel: its token is the right to read it.
	stream := func(w http.ResponseWriter, r *http.Request) { connectorsFor(d).Managed().ServeStream(w, r) }
	streamPath := func(r *http.Request) bool {
		return strings.HasPrefix(r.URL.Path, hubproto.CallStreamPath+"/") || strings.HasPrefix(r.URL.Path, platformAPI+"/connectors-managed/result/")
	}
	return []gate.Route{
		{Match: func(r *http.Request) bool { return pathIs(r, platformAPI+"/connectors-managed") }, Handler: http.HandlerFunc(handle)},
		{Match: streamPath, Handler: http.HandlerFunc(stream)},
	}
}

// hubConnections are the person's connections the hub keeps on their other machines, as the hub's MCP tools reach them
// (HRN-1822, stage 2): the catalog and a call through the holder, both through this machine's agent.
type hubConnections struct{ c agent.LocalConn }

func (h hubConnections) Catalog(ctx context.Context) ([]hubproto.RemoteConn, error) {
	ans, err := h.c.Do(ctx, hubproto.ConnRequest{Op: hubproto.ConnOpTools})
	if err != nil {
		return nil, err
	}
	return ans.Connections, nil
}

func (h hubConnections) Call(ctx context.Context, connection, tool string, args json.RawMessage) (json.RawMessage, error) {
	id := make([]byte, 12)
	_, _ = rand.Read(id)
	call := hubproto.ConnCall{CallID: hex.EncodeToString(id), Connection: connection, Tool: tool, Args: args}
	ans, err := h.c.Do(ctx, hubproto.ConnRequest{Op: hubproto.ConnOpCall, Call: &call})
	if err != nil {
		return nil, err
	}
	if ans.Call == nil {
		return nil, errors.New("the hub gave no answer to the call")
	}
	switch ans.Call.Outcome {
	case hubproto.CallOK:
		return ans.Call.Result, nil
	case hubproto.CallTooLarge:
		return nil, errors.New("the tool's answer is larger than 128 MiB: ask for less")
	case hubproto.CallNotHolder:
		return nil, errors.New("the connection is moving between machines: call again in a minute")
	}
	if ans.Call.Error != "" {
		return nil, errors.New(ans.Call.Error)
	}
	return nil, errors.New("the call failed on the connection's machine")
}

// newHubConnections is nil when this runtime has no machine agent with a hub; otherwise the hub's connections, the
// catalog kept for 30 s.
func newHubConnections(d deps) mcpconn.RemoteConnections {
	if _, err := os.Stat(filepath.Join(d.DataDir, "agent.json")); err != nil {
		return nil
	}
	return &mcpconn.CachedRemote{R: hubConnections{c: agent.LocalConn{DataDir: d.DataDir, TokenHeader: os.Getenv("RUNTIME_AGENT_TOKEN_HEADER")}}}
}
