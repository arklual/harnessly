package connectors

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"sync"
	"time"

	"github.com/ly-solutions/harnessly/internal/hubproto"
)

// Stage 2 of the managed path (HRN-1822, docs/hub/sources.md): the holder of a managed connection publishes its tools
// to the hub and answers the calls of agents of other machines that the hub passes on (conn.call). A call sent again
// with the same id is answered from memory, never made twice.

// Caller calls a tool of a managed connection this machine holds and gives the tool's own result (an MCP tools/call
// result).
type Caller func(ctx context.Context, b hubproto.Binding, tool string, args json.RawMessage) (json.RawMessage, error)

// ToolLister lists the tools of a managed connection this machine holds, for the hub's catalog.
type ToolLister func(ctx context.Context, b hubproto.Binding) ([]hubproto.ConnTool, error)

// ConnSecret reads the key of a managed connection this machine holds from the hub's safe: "value" and, for a header,
// "header".
type ConnSecret func(ctx context.Context, connection string) (map[string]string, error)

// defaultToolsEvery is how often the holder lists a connection's tools again.
const defaultToolsEvery = 10 * time.Minute

// callMemo is the outcome of one call, kept CallMemory by its id.
type callMemo struct {
	conn string
	at   time.Time
	done chan struct{}
	res  hubproto.ConnCallResult
}

// toolsOf is the state of a connection's catalog: what was sent last, and what waits to be.
type toolsOf struct {
	sent    string
	pending *hubproto.ConnTools
}

// Call answers a call the hub passed on: only for a connection this machine holds at the call's epoch.
func (m *Managed) Call(ctx context.Context, call hubproto.ConnCall) hubproto.ConnCallResult {
	now := m.now()
	m.mu.Lock()
	c := m.conns[call.Connection]
	if c == nil || call.Epoch != 0 && c.b.Epoch != call.Epoch {
		m.mu.Unlock()
		return hubproto.ConnCallResult{Outcome: hubproto.CallNotHolder, Error: "this machine does not hold the connection"}
	}
	b := c.b
	if m.calls == nil {
		m.calls = map[string]*callMemo{}
	}
	for id, x := range m.calls {
		if now.Sub(x.at) > hubproto.CallMemory {
			select {
			case <-x.done:
				delete(m.calls, id)
			default:
			}
		}
	}
	if x := m.calls[call.CallID]; x != nil && x.conn == call.Connection {
		m.mu.Unlock()
		select {
		case <-x.done:
			return x.res
		case <-ctx.Done():
			return hubproto.ConnCallResult{Outcome: hubproto.CallFailed, Error: "the same call is still running"}
		}
	}
	x := &callMemo{conn: call.Connection, at: now, done: make(chan struct{})}
	if call.CallID != "" {
		m.calls[call.CallID] = x
	}
	caller := m.Caller
	m.mu.Unlock()

	x.res = m.call(ctx, caller, b, call)
	close(x.done)
	return x.res
}

func (m *Managed) call(ctx context.Context, caller Caller, b hubproto.Binding, call hubproto.ConnCall) hubproto.ConnCallResult {
	if caller == nil {
		return hubproto.ConnCallResult{Outcome: hubproto.CallFailed, Error: "this machine calls no tools of managed connections"}
	}
	ctx, cancel := context.WithTimeout(ctx, hubproto.CallTimeout)
	defer cancel()
	res, err := caller(ctx, b, call.Tool, call.Args)
	switch {
	case errors.Is(err, context.DeadlineExceeded):
		return hubproto.ConnCallResult{Outcome: hubproto.CallFailed, Error: "the tool did not answer in time"}
	case err != nil:
		// The server's own words may carry a token: only what the connector chose to say goes back.
		msg := "the connection's server did not take the call"
		var said *Said
		if errors.As(err, &said) {
			msg = said.Message
		}
		m.log.Info("call through the holder failed", "connection", b.Connection, "tool", call.Tool, "error", err)
		return hubproto.ConnCallResult{Outcome: hubproto.CallFailed, Error: msg}
	case len(res) > hubproto.CallResultMax:
		return hubproto.ConnCallResult{Outcome: hubproto.CallTooLarge, Error: "the answer is larger than 8 MiB"}
	}
	return hubproto.ConnCallResult{Outcome: hubproto.CallOK, Result: res}
}

// refreshTools lists a connection's tools now and every ToolsEvery while it is held, and queues the catalog for the hub
// when it changed.
func (m *Managed) refreshTools(ctx context.Context, b hubproto.Binding) {
	list := m.ListTools
	if list == nil {
		return
	}
	for {
		tools, err := list(ctx, b)
		if ctx.Err() != nil {
			return
		}
		if err != nil {
			m.log.Info("tools of a managed connection not listed", "connection", b.Connection, "error", err)
		} else {
			if tools == nil {
				tools = []hubproto.ConnTool{}
			}
			hash := hubproto.ToolsHash(tools)
			m.mu.Lock()
			if c := m.conns[b.Connection]; c != nil && c.b.Epoch == b.Epoch && c.tools.sent != hash {
				c.tools.pending = &hubproto.ConnTools{Connection: b.Connection, Epoch: b.Epoch, Hash: hash, Tools: tools}
				m.kickLocked()
			}
			m.mu.Unlock()
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(dur(m.ToolsEvery, defaultToolsEvery)):
		}
	}
}

// pendingToolsLocked are the catalogs that wait to go.
func (m *Managed) pendingToolsLocked() []hubproto.ConnTools {
	var out []hubproto.ConnTools
	for _, c := range m.conns {
		if c.tools.pending != nil {
			out = append(out, *c.tools.pending)
		}
	}
	slices.SortFunc(out, func(a, b hubproto.ConnTools) int { return cmpStr(a.Connection, b.Connection) })
	return out
}

// toolsSentLocked marks the catalogs of a batch the hub took.
func (m *Managed) toolsSentLocked(sent []hubproto.ConnTools) {
	for _, t := range sent {
		c := m.conns[t.Connection]
		if c == nil || c.b.Epoch != t.Epoch {
			continue
		}
		c.tools.sent = t.Hash
		if c.tools.pending != nil && c.tools.pending.Hash == t.Hash {
			c.tools.pending = nil
		}
	}
}

// secretOf is the Instance.Secret of a managed source: the connection's key from the hub's safe, read when asked (the
// hub gives it only to the holder now, so a key is never kept on a machine that lost the binding).
func (m *Managed) secretOf(connection string) func(string) (string, error) {
	var mu sync.Mutex
	return func(string) (string, error) {
		mu.Lock()
		defer mu.Unlock()
		read := m.ConnSecret
		if read == nil {
			return "", errors.New("this machine reads no keys of managed connections")
		}
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		data, err := read(ctx, connection)
		if err != nil {
			return "", err
		}
		if data["value"] == "" {
			return "", errors.New("the hub gave no key for the connection")
		}
		return data["value"], nil
	}
}
