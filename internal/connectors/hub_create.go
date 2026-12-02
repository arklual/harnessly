package connectors

import (
	"context"
	"encoding/json"
	"errors"
	"time"
)

// finishHubCreate never falls back to running the source here: the hub may already
// have committed the cutover even if the answer was lost. Keep the intent for retry.
func (s *Service) finishHubCreate(ctx context.Context, c Conn) Conn {
	if !c.HubPending || c.HubID != "" {
		return c
	}
	next, err := s.ToHub(ctx, c.ID, true)
	if err == nil {
		return next
	}
	var merge *MergeOffer
	status := "waiting_for_hub"
	if errors.As(err, &merge) {
		status = "merge_required"
	}
	next, err = s.updateIf(c.ID, func(x *Conn) error {
		if !x.HubPending || x.HubError == status {
			return errNoHubStatusChange
		}
		x.HubError = status
		return nil
	})
	if err == nil {
		s.changed()
		return next
	}
	if fresh, e := s.Get(c.ID); e == nil {
		return fresh
	}
	return c
}

var errNoHubStatusChange = errors.New("unchanged hub status")

// RetryHubCreates resumes only creations whose owner chose the hub. Legacy local
// records, manual rollbacks and duplicate accounts awaiting a decision are untouched.
func (s *Service) RetryHubCreates(ctx context.Context, interval time.Duration) {
	tick := time.NewTicker(interval)
	defer tick.Stop()
	for {
		list, _ := s.List()
		for _, c := range list {
			if ctx.Err() != nil {
				return
			}
			if !c.HubPending || c.HubError == "merge_required" {
				continue
			}
			attempt, cancel := context.WithTimeout(ctx, time.Minute)
			s.finishHubCreate(attempt, c)
			cancel()
		}
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		}
	}
}

type hubCredentials interface {
	OwnField(context.Context, string, string) (string, error)
	HeldField(context.Context, string, string) (string, error)
}

// A rollback (or disconnect which unregisters a webhook) needs the current hub keys,
// not whatever might still lie in a staging safe from before the cutover.
func (s *Service) restoreStaging(ctx context.Context, c Conn) error {
	h, ok := s.Hub.(hubCredentials)
	if !ok || len(c.Secrets) == 0 {
		return nil
	}
	values := map[string]string{}
	for _, f := range c.Secrets {
		v, err := h.OwnField(ctx, c.ID, f)
		if err != nil {
			return err
		}
		if v == "" {
			return errors.New("the connection's key is missing from the hub safe")
		}
		values[f] = v
	}
	raw, err := json.Marshal(values)
	if err != nil {
		return err
	}
	return s.secrets.Put(SecretName(c.ID), string(raw))
}

type sourceEditor interface {
	EditSource(context.Context, Conn, string, map[string]string, map[string]string) error
}
