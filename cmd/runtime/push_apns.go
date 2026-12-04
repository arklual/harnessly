package main

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"time"

	"github.com/ly-solutions/harnessly/internal/agent"
	"github.com/ly-solutions/harnessly/internal/apns"
	"github.com/ly-solutions/harnessly/internal/hubproto"
)

// agentAPNs hands a notification for the person's iOS app (HRN-1903) to the machine's agent, which sends it to the hub:
// the developer account's key that Apple asks for is only the hub's.
type agentAPNs struct {
	dataDir string
	header  string
}

func newAgentAPNs(dataDir string) agentAPNs {
	return agentAPNs{dataDir: dataDir, header: os.Getenv("RUNTIME_AGENT_TOKEN_HEADER")}
}

const apnsRelayTimeout = 25 * time.Second

// SendAPNs answers Apple's status as the hub saw it: 410 drops the device; 0 is a failure on the way (the device stays).
func (a agentAPNs) SendAPNs(ctx context.Context, req apns.Request) (int, error) {
	timeout := apnsRelayTimeout
	if dl, ok := ctx.Deadline(); ok && time.Until(dl) < timeout {
		timeout = time.Until(dl)
	}
	in := hubproto.APNsPush{Env: req.Env, Token: req.Token, Payload: req.Payload, CollapseID: req.CollapseID, Urgent: req.Urgent}
	status, body, err := agent.CallLocal(nil, a.dataDir, a.header, "/push/apns", in, timeout)
	if err != nil {
		return 0, err
	}
	var out hubproto.APNsPushResult
	if status != http.StatusOK || json.Unmarshal(body, &out) != nil {
		return 0, errors.New("apns: the machine's agent did not pass the notification on")
	}
	if out.Status >= 300 || out.Status == 0 {
		return out.Status, errors.New("apns: " + out.Error)
	}
	return out.Status, nil
}
