package main

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"

	"github.com/ly-solutions/harnessly/internal/agent"
	"github.com/ly-solutions/harnessly/internal/connectors"
	"github.com/ly-solutions/harnessly/internal/connectors/mcprecipe"
	"github.com/ly-solutions/harnessly/internal/gate"
	"github.com/ly-solutions/harnessly/internal/hubproto"
	"github.com/ly-solutions/harnessly/internal/mcpconn"
	"github.com/ly-solutions/harnessly/internal/sameorigin"
)

// The connections the hub keeps and binds to this machine (HRN-1822, docs/hub/sources.md): the machine agent passes the
// hub's conn.bind, conn.unbind and conn.sync here, and the connectors' managed path sends its batches back through the
// agent. A connection that is not managed is untouched by all of it.

// startManaged wires the managed path of the runtime's connectors: batches through the machine agent, and the MCP
// server a recipe of an MCP connection calls made on this machine.
func startManaged(d deps, s *connectors.Service, header string) {
	m := s.Managed()
	m.Hub = agent.LocalSources{DataDir: d.DataDir, TokenHeader: header}
	m.Materialize = managedMaterialize(d)
	m.Start(context.Background())
}

// managedMaterialize makes what a managed source runs with: a connection of kind connector as its spec says; an MCP
// connection without sign-in (its config's url) as the recipe connector over the MCP server of that address, added to
// this machine's MCP connections when it is not there yet.
func managedMaterialize(d deps) connectors.Materialize {
	return func(ctx context.Context, b hubproto.Binding, src hubproto.BoundSource) (string, map[string]string, error) {
		if b.Kind != "mcp" {
			return connectors.DefaultMaterialize(ctx, b, src)
		}
		var spec connectors.SourceSpec
		if err := json.Unmarshal(src.Spec, &spec); err != nil || len(spec.Recipe) == 0 {
			return "", nil, errors.New("the source of an MCP connection is a recipe")
		}
		addr := b.Config["url"]
		if addr == "" {
			return "", nil, errors.New("the MCP connection has no address")
		}
		svc := mcpFor(d)
		list, err := svc.List()
		if err != nil {
			return "", nil, err
		}
		id := ""
		for _, srv := range list {
			if srv.URL == addr && srv.Owner == "" {
				id = srv.ID
				break
			}
		}
		if id == "" {
			srv, start, err := svc.Add(ctx, mcpconn.AddInput{URL: addr, Name: b.Name})
			if err != nil {
				return "", nil, err
			}
			if start != nil {
				_ = svc.Remove(srv.ID)
				return "", nil, errors.New("the MCP server asks to sign in: a managed connection with keys is not run yet")
			}
			id = srv.ID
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
	return []gate.Route{{Match: func(r *http.Request) bool { return pathIs(r, platformAPI+"/connectors-managed") }, Handler: http.HandlerFunc(handle)}}
}
