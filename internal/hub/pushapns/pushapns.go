// Package pushapns sends the machines' notifications for the person's iOS app to Apple's push service (HRN-1903): the
// event push.apns of a machine's link, answered with push.apns.result. The developer account's key is the hub's alone;
// a machine names a device token and the notification, the hub signs and sends it. Nothing is kept.
package pushapns

import (
	"context"
	"encoding/json"
	"net/http"
	"sync"
	"time"

	"github.com/ly-solutions/harnessly/internal/apns"
	"github.com/ly-solutions/harnessly/internal/hub/config"
	"github.com/ly-solutions/harnessly/internal/hub/store"
	"github.com/ly-solutions/harnessly/internal/hubproto"
)

// Sender sends one request to Apple (apns.Client).
type Sender interface {
	Send(ctx context.Context, req apns.Request) (int, error)
}

// Service answers push.apns. A nil Sender (no key configured) answers 501.
type Service struct {
	Sender Sender
	// PerMinute is how many notifications one machine may send in a minute; 0 means 120.
	PerMinute int
	Now       func() time.Time

	mu      sync.Mutex
	windows map[string]*window
}

type window struct {
	start time.Time
	n     int
}

// New is the service of cfg's key: nil Sender when the key is not set or not readable (err says why).
func New(cfg config.APNsConfig) (*Service, error) {
	s := &Service{}
	if cfg.Key == "" {
		return s, nil
	}
	key, err := apns.ParseKey([]byte(cfg.Key), cfg.KeyID, cfg.TeamID, cfg.Topic)
	if err != nil {
		return s, err
	}
	s.Sender = &apns.Client{Key: key}
	return s, nil
}

func (s *Service) now() time.Time {
	if s.Now != nil {
		return s.Now()
	}
	return time.Now()
}

// allow counts a notification of a machine in the current minute.
func (s *Service) allow(machineID string) bool {
	limit := s.PerMinute
	if limit <= 0 {
		limit = 120
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.windows == nil {
		s.windows = map[string]*window{}
	}
	now := s.now()
	w := s.windows[machineID]
	if w == nil || now.Sub(w.start) >= time.Minute {
		if len(s.windows) > 10000 {
			s.windows = map[string]*window{}
		}
		w = &window{start: now}
		s.windows[machineID] = w
	}
	w.n++
	return w.n <= limit
}

// Push sends the notification of raw (an APNsPush) for machine m; the answer carries Apple's status.
func (s *Service) Push(ctx context.Context, m store.Machine, raw json.RawMessage) hubproto.APNsPushResult {
	var in hubproto.APNsPush
	if json.Unmarshal(raw, &in) != nil {
		return hubproto.APNsPushResult{Status: http.StatusBadRequest, Error: "bad json"}
	}
	out := hubproto.APNsPushResult{RequestID: in.RequestID}
	switch {
	case s == nil || s.Sender == nil:
		out.Status, out.Error = http.StatusNotImplemented, "this hub has no key for Apple's push service"
	case !s.allow(m.ID):
		out.Status, out.Error = http.StatusTooManyRequests, "too many notifications"
	default:
		status, err := s.Sender.Send(ctx, apns.Request{Env: in.Env, Token: in.Token, Payload: in.Payload, CollapseID: in.CollapseID, Urgent: in.Urgent})
		out.Status = status
		if err != nil {
			out.Error = err.Error()
		}
	}
	return out
}
