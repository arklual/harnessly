package mcpconn

import (
	"context"
	"encoding/json"
	"fmt"
	"sort"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/ly-solutions/harnessly/internal/hubproto"
)

// The connections the hub keeps (HRN-1822, stage 2, docs/hub/sources.md): a managed connection held by another machine
// of the person is found and called through the hub's tools here like a connection of this machine. A connection this
// machine holds is a server of its own already and is not listed twice.

// RemoteConnections reaches the hub's managed connections: their catalog and a call through their holder.
type RemoteConnections interface {
	Catalog(ctx context.Context) ([]hubproto.RemoteConn, error)
	Call(ctx context.Context, connection, tool string, args json.RawMessage) (json.RawMessage, error)
}

// remoteRef is how an agent names a remote connection: hub-<id>.
const remotePrefix = "hub-"

func remoteSlug(c hubproto.RemoteConn) string { return remotePrefix + c.ID }

// remotes are the managed connections held elsewhere ("" error: none, or the hub is not asked).
func (h *Hub) remotes(ctx context.Context) []hubproto.RemoteConn {
	if h.Remote == nil {
		return nil
	}
	list, err := h.Remote.Catalog(ctx)
	if err != nil {
		return nil
	}
	out := list[:0:0]
	for _, c := range list {
		if !c.Held {
			out = append(out, c)
		}
	}
	return out
}

// remote finds a remote connection by its slug, id or name.
func (h *Hub) remote(ctx context.Context, ref string) (hubproto.RemoteConn, bool) {
	ref = strings.TrimSpace(ref)
	for _, c := range h.remotes(ctx) {
		if ref == remoteSlug(c) || ref == c.ID || strings.EqualFold(ref, c.Name) {
			return c, true
		}
	}
	return hubproto.RemoteConn{}, false
}

// remoteHits are the tools of remote connections matching the words, as search_tools lists them.
func (h *Hub) remoteHits(ctx context.Context, ws []string, limit int) string {
	type hit struct {
		c     hubproto.RemoteConn
		t     hubproto.ConnTool
		score int
	}
	var hits []hit
	for _, c := range h.remotes(ctx) {
		base := scoreOf(ws, c.Name)
		for _, t := range c.Tools {
			if sc := scoreOf(ws, t.Name, t.Description); sc > 0 || base > 0 {
				hits = append(hits, hit{c, t, sc*2 + base})
			}
		}
	}
	sort.SliceStable(hits, func(i, j int) bool { return hits[i].score > hits[j].score })
	var b strings.Builder
	for i, x := range hits {
		if i == limit {
			fmt.Fprintf(&b, "… %d more on other machines; narrow the query\n", len(hits)-limit)
			break
		}
		d := x.t.Description
		if utf8.RuneCountInString(d) > 140 {
			d = string([]rune(d)[:140]) + "…"
		}
		note := " [on another machine]"
		if !x.c.Online {
			note = " [its machine is offline]"
		}
		fmt.Fprintf(&b, "%s.%s%s — %s\n", remoteSlug(x.c), x.t.Name, note, d)
	}
	return b.String()
}

// remoteLines name the remote connections for connections(query).
func (h *Hub) remoteLines(ctx context.Context, ws []string) string {
	var b strings.Builder
	for _, c := range h.remotes(ctx) {
		names := make([]string, 0, len(c.Tools))
		top := scoreOf(ws, c.Name)
		for _, t := range c.Tools {
			names = append(names, t.Name)
			top = max(top, scoreOf(ws, t.Name, t.Description))
		}
		if len(ws) > 0 && top == 0 {
			continue
		}
		state := "on another machine of yours"
		if !c.Online {
			state = "its machine is offline"
		}
		fmt.Fprintf(&b, "%s (%s, %s): %s\n", remoteSlug(c), c.Name, state, strings.Join(names, ", "))
	}
	return b.String()
}

// remoteSchema is tool_schema of a remote connection.
func remoteSchema(c hubproto.RemoteConn, tool string) map[string]any {
	for _, t := range c.Tools {
		if t.Name == tool {
			b, _ := json.MarshalIndent(t, "", " ")
			return textResult(string(b), false)
		}
	}
	names := make([]string, 0, len(c.Tools))
	for _, t := range c.Tools {
		names = append(names, t.Name)
	}
	return textResult(fmt.Sprintf("%s has no tool %q; its tools: %s", remoteSlug(c), tool, strings.Join(names, ", ")), true)
}

// CachedRemote keeps the catalog of a RemoteConnections for a while, so each search does not ask the hub.
type CachedRemote struct {
	R   RemoteConnections
	TTL time.Duration

	mu   sync.Mutex
	at   time.Time
	list []hubproto.RemoteConn
}

// Catalog is the catalog, asked again after TTL (30 s when 0).
func (c *CachedRemote) Catalog(ctx context.Context) ([]hubproto.RemoteConn, error) {
	ttl := c.TTL
	if ttl == 0 {
		ttl = 30 * time.Second
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if !c.at.IsZero() && time.Since(c.at) < ttl {
		return c.list, nil
	}
	list, err := c.R.Catalog(ctx)
	if err != nil {
		// A hub that does not answer keeps what was known (or nothing) for one more TTL: a search does not wait on it
		// each time.
		c.at = time.Now()
		return c.list, err
	}
	c.list, c.at = list, time.Now()
	return list, nil
}

// Call calls through the hub.
func (c *CachedRemote) Call(ctx context.Context, connection, tool string, args json.RawMessage) (json.RawMessage, error) {
	return c.R.Call(ctx, connection, tool, args)
}
