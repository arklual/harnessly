package typist

import (
	"context"
	"errors"
	"fmt"
	"sync/atomic"
	"time"
)

// The pane lock has two terms. A writer holds a pane for HoldLimit at most: past it the lock is let go for it, so a
// writer that hangs (a tmux that never answers, a wait that never ends) does not keep every other writer out for good.
// A writer waits for a pane for WaitLimit at most (or its context's end, whichever is first) and is told who is in the
// way, instead of hanging behind it.
const (
	// HoldLimit is longer than the longest honest hold: a message with pictures typed into a loaded agent takes tens of
	// seconds, a dialog driven by keys about as much.
	HoldLimit = 2 * time.Minute
	// WaitLimit is how long LockContext waits for a pane when its context names no sooner end.
	WaitLimit = 45 * time.Second
	// ProbeLimit is how long the terminal server may take to answer before anything is typed: a server slower than
	// this takes each key later than the typist's own waits, and the keys of one message arrive apart.
	ProbeLimit = 2 * time.Second

	lockPoll = 20 * time.Millisecond
)

// holdLimit and waitLimit are the terms in force; the tests shorten them.
var (
	holdLimit = HoldLimit
	waitLimit = WaitLimit
)

// OnExpired, when set, is told of a pane whose writer held it past HoldLimit: the lock was let go for it.
var OnExpired func(pane string, held time.Duration)

var expired atomic.Int64

// Expired counts the holds that ended by their term.
func Expired() int64 { return expired.Load() }

// BusyError is a pane another writer holds: the wait for it ended, nothing was typed.
type BusyError struct {
	Pane   string
	Waited time.Duration
	// Cause is the context's error when it ended the wait, nil when WaitLimit did.
	Cause error
}

func (e *BusyError) Error() string {
	return fmt.Sprintf("pane %s is held by another writer: waited %s, nothing was typed", e.Pane, e.Waited.Round(10*time.Millisecond))
}

func (e *BusyError) Unwrap() error { return e.Cause }

// SlowError is a terminal server that did not answer in ProbeLimit: nothing was typed, the write is to be tried later.
type SlowError struct {
	Pane  string
	Cause error
}

func (e *SlowError) Error() string {
	return fmt.Sprintf("the terminal of pane %s answers too slowly to type into it: %v", e.Pane, e.Cause)
}

func (e *SlowError) Unwrap() error { return e.Cause }

// IsSlow says the error is a write put off because the terminal server answers too slowly.
func IsSlow(err error) bool {
	var slow *SlowError
	return errors.As(err, &slow)
}

// leased gives a hold its term: unlock is called at HoldLimit when the writer has not called it by then.
func leased(pane string, unlock func()) func() {
	limit := holdLimit
	t := time.AfterFunc(limit, func() {
		expired.Add(1)
		unlock()
		if OnExpired != nil {
			OnExpired(pane, limit)
		}
	})
	return func() {
		t.Stop()
		unlock()
	}
}

// LockContext takes the pane's lock like Lock, but waits no longer than ctx and WaitLimit let it: a *BusyError says
// the pane stayed with another writer, and nothing is held.
func LockContext(ctx context.Context, pane string) (unlock func(), err error) {
	start := time.Now()
	tick := time.NewTicker(lockPoll)
	defer tick.Stop()
	for {
		if unlock, ok := TryLock(pane); ok {
			return unlock, nil
		}
		waited := time.Since(start)
		if waited >= waitLimit {
			return nil, &BusyError{Pane: pane, Waited: waited}
		}
		select {
		case <-ctx.Done():
			return nil, &BusyError{Pane: pane, Waited: time.Since(start), Cause: ctx.Err()}
		case <-tick.C:
		}
	}
}

// Responder is a terminal server that can say whether it answers in time for a pane: nil when it does, an error
// when it took longer than ProbeLimit.
type Responder interface {
	Responsive(pane string) error
}

// Prober is a Pane that can say the same of itself; Type asks it before the first key.
type Prober interface {
	Responsive() error
}

// Write is how anything but Type puts keys into a pane: write runs with the pane's lock held, after the terminal
// server answered in time. server is what the keys go through; one that is a Responder is asked first, and a slow
// answer is a *SlowError with nothing typed. A pane of "" is nobody's: write runs as it is.
func Write(ctx context.Context, server any, pane string, write func() error) error {
	if pane == "" {
		return write()
	}
	unlock, err := LockContext(ctx, pane)
	if err != nil {
		return err
	}
	defer unlock()
	if r, ok := server.(Responder); ok {
		if err := r.Responsive(pane); err != nil {
			return &SlowError{Pane: pane, Cause: err}
		}
	}
	return write()
}
