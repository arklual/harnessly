package main

import (
	"context"
	"encoding/json"
	"errors"

	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/ly-solutions/harnessly/internal/agent"
	"github.com/ly-solutions/harnessly/internal/connectors"
	"github.com/ly-solutions/harnessly/internal/hubproto"
	"github.com/ly-solutions/harnessly/internal/mcpconn"
	"github.com/ly-solutions/harnessly/internal/secrets"
)

// The cutover of this machine's connections to the hub (HRN-1822, stage 3, docs/hub/sources.md «Переезд»): the page's
// switch «Хаб управляет», the consent to keep keys in the hub's safe, a merge with the same account from another machine,
// and the sign-in of an OAuth connection through the hub.

// hubLink is the hub's side of the cutover through this machine's agent: /agent/conn and the owner's safe.
type hubLink struct {
	conn agent.LocalConn
	safe agent.LocalSafe
}

func (h hubLink) Cutover(ctx context.Context, c hubproto.Cutover) (hubproto.CutoverAnswer, error) {
	op := hubproto.ConnOpCutover
	if c.NewSource {
		op = hubproto.ConnOpCreateSource
	}
	ans, err := h.conn.Do(ctx, hubproto.ConnRequest{Op: op, Cutover: &c})
	if err != nil {
		return hubproto.CutoverAnswer{}, err
	}
	if ans.Cutover == nil {
		return hubproto.CutoverAnswer{}, errors.New("the hub gave no answer to the cutover")
	}
	return *ans.Cutover, nil
}

func (h hubLink) Release(ctx context.Context, connection string) (hubproto.Release, error) {
	ans, err := h.conn.Do(ctx, hubproto.ConnRequest{Op: hubproto.ConnOpRelease, Connection: connection})
	if err != nil {
		return hubproto.Release{}, err
	}
	if ans.Release == nil {
		return hubproto.Release{}, errors.New("the hub gave no state back")
	}
	return *ans.Release, nil
}

// Move binds a managed connection of the person to this machine (stage 5, «Перенести сюда»).
func (h hubLink) Move(ctx context.Context, connection string) error {
	_, err := h.conn.Do(ctx, hubproto.ConnRequest{Op: hubproto.ConnOpMove, Connection: connection})
	return err
}

func (h hubLink) PutSecret(ctx context.Context, name, value string) error {
	return h.safe.Write(ctx, agent.SafeOwnFolder+"/"+name, map[string]string{"value": value})
}

func (h hubLink) Catalog(ctx context.Context) ([]hubproto.RemoteConn, error) {
	ans, err := h.conn.Do(ctx, hubproto.ConnRequest{Op: hubproto.ConnOpTools})
	if err != nil {
		return nil, err
	}
	return ans.Connections, nil
}

// wireCutover gives the connectors service its hub, when this runtime has a machine agent with one, and the address and
// key of a recipe's MCP server.
func wireCutover(d deps, s *connectors.Service, header string) {
	if _, err := os.Stat(filepath.Join(d.DataDir, "agent.json")); err != nil {
		return
	}
	s.Hub = hubLink{conn: agent.LocalConn{DataDir: d.DataDir, TokenHeader: header}, safe: agent.LocalSafe{DataDir: d.DataDir, TokenHeader: header}}
	s.MCPServer = func(ctx context.Context, id string) (connectors.MCPServerInfo, error) {
		svc := mcpFor(d)
		ref, exact := strings.CutPrefix(id, mcpconn.RecipeAccountPrefix)
		srv, err := svc.GetExact(ref)
		if err != nil && !exact && errors.Is(err, mcpconn.ErrNotFound) {
			// Legacy recipes can name a slug or alias. Freeze what the local poller would resolve.
			list, listErr := svc.List()
			if listErr != nil {
				return connectors.MCPServerInfo{}, listErr
			}
			for _, candidate := range list {
				if candidate.Is(ref) {
					srv, err = candidate, nil
					break
				}
			}
		}
		if err != nil {
			return connectors.MCPServerInfo{}, err
		}
		if srv.Owner != "" {
			return connectors.MCPServerInfo{}, connectors.Sayf("An app's private account cannot be moved as a recipe")
		}
		if exact || srv.SeparateAccount || srv.Transport == mcpconn.Stdio || srv.Transport == mcpconn.API || !portableRecipeURL(srv.URL) {
			return connectors.MCPServerInfo{LocalAccount: mcpconn.RecipeAccountPrefix + srv.ID}, nil
		}
		info := connectors.MCPServerInfo{URL: srv.URL}
		switch srv.Auth {
		case mcpconn.AuthHeader:
			h, err := svc.Authorize(ctx, srv.ID)
			if err != nil {
				return info, err
			}
			name := srv.HeaderName
			if name == "" {
				name = "Authorization"
			}
			info.HeaderName, info.HeaderValue = name, h.Get(name)
		case mcpconn.AuthOAuth:
			info.OAuth = true
		}
		return info, nil
	}
}

// hubSignin begins the sign-in of a connection the hub keeps through the hub: the endpoints discovered here (the hub
// never fetches metadata), set on the hub's connection, then the provider's page.
func hubSignin(ctx context.Context, d deps, s *connectors.Service, id string) (string, error) {
	c, err := s.Get(id)
	if err != nil {
		return "", err
	}
	if c.HubID == "" || s.Hub == nil {
		return "", errors.New("the hub does not run this connection")
	}
	link, ok := s.Hub.(hubLink)
	if !ok {
		return "", errors.New("this machine has no hub that keeps connections")
	}
	addr := ""
	if c.Connector == "mcp-recipe" {
		if srv, err := mcpFor(d).Get(c.Config["server"]); err == nil {
			addr = srv.URL
		}
	}
	if addr == "" {
		return "", errors.New("the connection does not sign in with OAuth")
	}
	pctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	probe, err := mcpFor(d).Probe(pctx, addr)
	cancel()
	if err != nil {
		return "", err
	}
	ep, ok := probe.OAuthEndpoints()
	if !ok {
		return "", errors.New("the server does not sign in with OAuth")
	}
	if _, err := link.conn.Do(ctx, hubproto.ConnRequest{Op: hubproto.ConnOpOAuthSet, Connection: c.HubID, OAuth: &hubproto.OAuthSettings{
		AuthorizeEndpoint: ep.Authorize, TokenEndpoint: ep.Token, RegisterEndpoint: ep.Register, Scope: ep.Scope, Resource: ep.Resource}}); err != nil {
		return "", err
	}
	ans, err := link.conn.Do(ctx, hubproto.ConnRequest{Op: hubproto.ConnOpOAuthStart, Connection: c.HubID})
	if err != nil {
		return "", err
	}
	return ans.URL, nil
}

// hubRefusal answers what the cutover refused in words the page acts on.
func hubRefusal(w http.ResponseWriter, err error) {
	var consent *connectors.NeedConsent
	var merge *connectors.MergeOffer
	var ce *agent.ConnError
	switch {
	case errors.As(err, &consent):
		secretJSON(w, http.StatusConflict, map[string]any{"error": "consent_needed", "message": err.Error(), "secrets": consent.Fields})
	case errors.As(err, &merge):
		secretJSON(w, http.StatusConflict, map[string]any{"error": "merge_proposed", "message": err.Error(), "existing": map[string]string{
			"connection": merge.Proposal.Connection, "name": merge.Proposal.Name, "machineName": merge.Proposal.MachineName}})
	case errors.Is(err, connectors.ErrNotMovable):
		secretJSON(w, http.StatusConflict, map[string]string{"error": "not_movable", "message": err.Error()})
	case errors.As(err, &ce):
		secretJSON(w, http.StatusBadGateway, map[string]string{"error": "hub", "message": ce.Error()})
	default:
		connectorRefusal(w, err)
	}
}

func (h hubLink) Call(ctx context.Context, rc hubproto.RemoteConn, tool string, args json.RawMessage) (json.RawMessage, error) {
	return (hubConnections{c: h.conn}).Call(ctx, rc, tool, args)
}

// ApprovedAction is deliberately not implemented by hubConnections (the general MCP tool API).
func (h hubLink) ApprovedAction(ctx context.Context, rc hubproto.RemoteConn, proposal, chat, action string, args map[string]string) (string, error) {
	raw, err := json.Marshal(args)
	if err != nil {
		return "", err
	}
	call := hubproto.ConnCall{Connection: rc.ID, Version: rc.Version, CallID: proposal, Chat: chat, Tool: action, Args: raw, ViaHolder: true}
	ans, err := h.conn.Do(ctx, hubproto.ConnRequest{Op: hubproto.ConnOpApprovedAction, Call: &call})
	if err != nil {
		return "", err
	}
	if ans.Call == nil {
		return "", errors.New("no answer from the connection holder")
	}
	if ans.Call.Outcome != hubproto.CallOK {
		return "", errors.New("the connection holder refused the action: " + ans.Call.Error)
	}
	var result string
	if err = json.Unmarshal(ans.Call.Result, &result); err != nil {
		return "", errors.New("invalid response from the connection holder")
	}
	return result, nil
}

func (h hubLink) OwnField(ctx context.Context, id, field string) (string, error) {
	value, err := h.safe.Read(ctx, agent.SafeOwnFolder+"/connector-"+id+"-"+field)
	if err != nil {
		return "", err
	}
	return value["value"], nil
}
func (h hubLink) HeldField(ctx context.Context, conn, field string) (string, error) {
	return h.safe.ConnField(ctx, conn, field)
}

func (h hubLink) ForgetSource(ctx context.Context, c connectors.Conn, cleanup func([]byte)) error {
	ans, err := h.conn.Do(ctx, hubproto.ConnRequest{Op: hubproto.ConnOpForgetSource, Connection: c.HubID, OriginID: c.ID})
	if err != nil {
		return err
	}
	if ans.Release != nil && cleanup != nil {
		cleanup(ans.Release.State.Memo)
	}
	fields := append([]string{}, c.Secrets...)
	if c.Connector == "mcp-recipe" {
		fields = append(fields, "key")
	}
	for _, f := range fields {
		if err := h.safe.Delete(ctx, agent.SafeOwnFolder+"/connector-"+c.ID+"-"+f); err != nil && secrets.ReasonOf(err) != secrets.ReasonNotFound {
			return err
		}
	}
	return nil
}

func (h hubLink) EditSource(ctx context.Context, c connectors.Conn, name string, previous, next map[string]string) error {
	edit := hubproto.OriginEdit{Name: name}
	if next != nil {
		edit.Previous, edit.Next = connectors.LocalRecipeSpec(previous), connectors.LocalRecipeSpec(next)
	}
	_, err := h.conn.Do(ctx, hubproto.ConnRequest{Op: hubproto.ConnOpEditSource, Connection: c.HubID, OriginID: c.ID, Edit: &edit})
	return err
}
