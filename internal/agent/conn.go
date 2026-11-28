package agent

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"time"

	"github.com/ly-solutions/harnessly/internal/hubproto"
)

// The calls of this machine's agents to the connections the hub keeps (HRN-1822, stage 2, docs/hub/sources.md): the
// runtime asks the catalog of the owner's managed connections and calls a tool of one held by another machine through
// this agent; the agent signs the request with the machine's key and posts it to the hub's /agent/conn.

// ConnRoute is the loopback route the runtime sends its requests about the hub's connections through.
const ConnRoute = "/conn/hub"

// ConnError is the hub's refusal of a request about its connections: its code (hubproto.Conn*) and its words.
type ConnError struct {
	Status  int
	Code    string
	Message string
}

func (e *ConnError) Error() string {
	if e.Message != "" {
		return e.Message
	}
	return fmt.Sprintf("the hub answered %d %s", e.Status, e.Code)
}

// RequestConn sends one request to the hub's /agent/conn, signed with the machine's key over the body.
func RequestConn(ctx context.Context, m *MachineFile, client *http.Client, now time.Time, req hubproto.ConnRequest) (hubproto.ConnAnswer, error) {
	var ans hubproto.ConnAnswer
	host, err := hubproto.DialHost(m.DialURL)
	if err != nil {
		return ans, err
	}
	u, err := url.Parse(m.DialURL)
	if err != nil {
		return ans, err
	}
	switch u.Scheme {
	case "wss":
		u.Scheme = "https"
	case "ws":
		u.Scheme = "http"
	}
	u.Path, u.RawQuery = hubproto.ConnPath, ""
	raw, err := json.Marshal(req)
	if err != nil {
		return ans, err
	}
	if len(raw) > hubproto.MaxConnBody {
		return ans, &ConnError{Status: http.StatusRequestEntityTooLarge, Code: "too_large", Message: "the arguments are larger than the hub takes"}
	}
	auth, err := hubproto.SignConn(m.SigningKey(), m.MachineID, now, host, raw)
	if err != nil {
		return ans, err
	}
	ctx, cancel := context.WithTimeout(ctx, hubproto.CallTimeout+10*time.Second)
	defer cancel()
	hr, err := http.NewRequestWithContext(ctx, http.MethodPost, u.String(), bytes.NewReader(raw))
	if err != nil {
		return ans, err
	}
	hr.Header.Set("Authorization", auth)
	hr.Header.Set("Content-Type", "application/json")
	if client == nil {
		client = &http.Client{}
	}
	res, err := client.Do(hr)
	if err != nil {
		return ans, fmt.Errorf("could not reach the hub at %s: %w", m.HubURL, err)
	}
	defer res.Body.Close()
	out, _ := io.ReadAll(io.LimitReader(res.Body, hubproto.CallResultMax+1<<20))
	if res.StatusCode != http.StatusOK {
		var e struct{ Error, Message string }
		_ = json.Unmarshal(out, &e)
		return ans, &ConnError{Status: res.StatusCode, Code: e.Error, Message: e.Message}
	}
	if err := json.Unmarshal(out, &ans); err != nil {
		return ans, errors.New("the hub gave an answer that is not about connections")
	}
	return ans, nil
}

// connRoute is POST /conn/hub on the loopback: the runtime's request about the hub's connections, sent on to the hub.
func (a *Agent) connRoute(w http.ResponseWriter, r *http.Request) {
	if !tokenMatches(r.Header.Get(a.cfg.LocalTokenHeader), a.localToken) {
		reply(w, 403, map[string]string{"error": "no local agent token (agent.json in the data directory)"})
		return
	}
	if a.cfg.Machine == nil {
		reply(w, 409, map[string]string{"error": "no_hub", "message": "this machine has no hub that keeps its connections"})
		return
	}
	var req hubproto.ConnRequest
	if err := json.NewDecoder(io.LimitReader(r.Body, hubproto.MaxConnBody)).Decode(&req); err != nil {
		reply(w, 400, map[string]string{"error": "bad_request", "message": "not a request about connections"})
		return
	}
	ans, err := RequestConn(r.Context(), a.cfg.Machine, nil, time.Now(), req)
	if err != nil {
		var ce *ConnError
		if errors.As(err, &ce) {
			reply(w, ce.Status, map[string]string{"error": ce.Code, "message": ce.Message})
			return
		}
		reply(w, 502, map[string]string{"error": "hub_unreachable", "message": err.Error()})
		return
	}
	reply(w, 200, ans)
}

// LocalConn is the hub's /agent/conn as the runtime sees it: through the machine agent whose agent.json lies in DataDir.
type LocalConn struct {
	DataDir, TokenHeader string
	HTTP                 *http.Client
}

// Do sends one request through the agent. A refusal of the hub comes back as a *ConnError.
func (l LocalConn) Do(_ context.Context, req hubproto.ConnRequest) (hubproto.ConnAnswer, error) {
	var ans hubproto.ConnAnswer
	status, raw, err := CallLocal(l.HTTP, l.DataDir, l.TokenHeader, ConnRoute, req, hubproto.CallTimeout+15*time.Second)
	if err != nil {
		return ans, fmt.Errorf("the machine agent: %w", err)
	}
	if status != http.StatusOK {
		var e struct{ Error, Message string }
		_ = json.Unmarshal(raw, &e)
		return ans, &ConnError{Status: status, Code: e.Error, Message: e.Message}
	}
	if err := json.Unmarshal(raw, &ans); err != nil {
		return ans, errors.New("the machine agent gave an answer that is not about connections")
	}
	return ans, nil
}

// ConnSecret reads the key of a managed connection this machine holds from the hub's safe: kind, value and header.
func (l LocalSafe) ConnSecret(_ context.Context, connection string) (map[string]string, error) {
	ans, err := l.call(hubproto.SecretsRequest{Op: hubproto.SecretsConn, Name: connection})
	return ans.Data, err
}

// ConnField reads a field of a held connection kept in the owner's safe in the hub (a webhook's signing secret, a
// token to register it): SecretsConn with the field as its path; the hub answers only the holder now.
func (l LocalSafe) ConnField(_ context.Context, connection, field string) (string, error) {
	ans, err := l.call(hubproto.SecretsRequest{Op: hubproto.SecretsConn, Name: connection, Path: field})
	return ans.Data["value"], err
}
