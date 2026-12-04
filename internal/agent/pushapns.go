package agent

import (
	"encoding/json"
	"net/http"
	"time"

	"github.com/ly-solutions/harnessly/internal/hubproto"
)

// A notification for the person's iOS app (hubproto.APNsPush, HRN-1903): POST /push/apns on the local port, with the
// local token, goes to the machine's own hub as the event push.apns, and the answer is what the hub said (op
// push.apns.result): Apple's status. An observe link is not asked: that hub does not own the machine, and its key is not
// this person's app's.

const (
	pushAPNsTO  = 20 * time.Second
	pushAPNsMax = 8 * 1024
)

// pushAPNsRoute serves /push/apns: the body is an APNsPush without its request id, the answer an APNsPushResult.
func (a *Agent) pushAPNsRoute(w http.ResponseWriter, r *http.Request) {
	if !tokenMatches(r.Header.Get(a.cfg.LocalTokenHeader), a.localToken) {
		reply(w, 403, map[string]string{"error": "no local agent token (agent.json in the data directory)"})
		return
	}
	var in hubproto.APNsPush
	if json.NewDecoder(http.MaxBytesReader(w, r.Body, pushAPNsMax)).Decode(&in) != nil {
		reply(w, 400, map[string]string{"error": "bad json"})
		return
	}
	if a.hub == nil || a.hub.observe || a.hub.policy.Disabled() {
		reply(w, 200, hubproto.APNsPushResult{Status: http.StatusNotImplemented, Error: "this machine is not linked to a hub"})
		return
	}
	in.RequestID = newRequestID()
	frame, err := marshal(struct {
		Event string `json:"event"`
		hubproto.APNsPush
	}{hubproto.EventPushAPNs, in})
	if err != nil {
		reply(w, 500, map[string]string{"error": "not encoded"})
		return
	}
	res := a.ask(in.RequestID, pushAPNsTO, func() bool {
		links := a.hub.hubLinks()
		if len(links) == 0 {
			return false
		}
		links[0].sendEvent(hubproto.EventPushAPNs, frame)
		return true
	})
	out := hubproto.APNsPushResult{RequestID: in.RequestID}
	if res.Status == http.StatusOK && json.Unmarshal(res.Body, &out) == nil {
		reply(w, 200, out)
		return
	}
	out.Status, out.Error = 0, "the hub did not answer"
	reply(w, 200, out)
}

// opPushAPNsResult takes the hub's answer to a push and hands it to the request that waits for it.
func (h *hub) opPushAPNsResult(req map[string]json.RawMessage) (any, func(), error) {
	requestID, _ := field[string](req, "requestId")
	body, err := json.Marshal(req)
	if err != nil {
		return nil, nil, invalid("the answer was not read")
	}
	h.a.settleDoc(requestID, DocResult{Status: http.StatusOK, Body: body})
	return map[string]bool{"settled": true}, nil, nil
}
