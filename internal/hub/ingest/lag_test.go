package ingest

import (
	"errors"
	"testing"
	"time"

	"github.com/ly-solutions/harnessly/internal/hub/httpx"
)

func TestLagIsTheLongestWaitOfSpendNotStoredYet(t *testing.T) {
	now := time.Unix(1_700_000_000, 0)
	s := New(Deps{Now: func() time.Time { return now }})
	defer s.Close()
	if lag, n := s.Lag(); lag != 0 || n != 0 {
		t.Fatalf("lag of an idle hub = %v, %d", lag, n)
	}
	s.mu.Lock()
	s.waiting["old"], s.waiting["new"], s.waiting["gone"] = now.Add(-90*time.Second), now.Add(-5*time.Second), now.Add(-time.Hour)
	// A machine that went away is not the hub being behind; a failed pull is.
	s.pulled("gone", httpx.ErrMachineOffline)
	s.pulled("old", errors.New("database is down"))
	s.mu.Unlock()
	if lag, n := s.Lag(); lag != 90*time.Second || n != 2 {
		t.Fatalf("lag = %v of %d machines, want 1m30s of 2", lag, n)
	}
	s.mu.Lock()
	s.again["new"] = true
	s.pulled("old", nil) // emptied
	s.pulled("new", nil) // emptied, and told of more meanwhile: the wait starts anew
	s.mu.Unlock()
	if lag, n := s.Lag(); lag != 0 || n != 1 {
		t.Fatalf("lag = %v of %d machines, want 0 of 1", lag, n)
	}
}
