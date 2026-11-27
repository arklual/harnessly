package eventbus

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"time"

	"github.com/ly-solutions/harnessly/internal/hub/store"
)

// Outcomes of one event of AppendTx.
const (
	OutcomeOK      = "ok"      // journaled
	OutcomeDup     = "dup"     // the owner has it already (its via merged)
	OutcomeOff     = "off"     // its trigger is off: taken and dropped
	OutcomeInvalid = "invalid" // did not pass normalize: skipped
)

// Appended is what AppendTx did with one event: its outcome, and the event as journaled (or the one already there,
// for a duplicate). Err says why an invalid one was skipped.
type Appended struct {
	Outcome string
	Event   Event
	Err     error
}

// AppendTx journals a batch inside the caller's transaction (a commit of a managed source, HRN-1822): q is the
// transaction, run by the caller with store.TxRetry. It takes bus_seq first, for the whole batch at once
// (UPDATE bus_seq SET n = n + len), and only then looks for duplicates, so it locks in the same order as Append
// (bus_seq → bus_triggers) and two writers of one fingerprint, an Append and an AppendTx, see each other under the
// counter's lock. Each event has an outcome of its own: one invalid or switched off event never rolls the batch back.
// The seqs of the events that were not journaled stay unused, as Append leaves them.
//
// The caller tells the bus when its transaction committed (Committed): the subscriptions wake then, as after Append.
func (b *Bus) AppendTx(ctx context.Context, q store.Q, events []Event) ([]Appended, error) {
	now := b.now()
	out := make([]Appended, len(events))
	valid := 0
	for i, e := range events {
		n, err := e.normalize(now)
		if err != nil {
			out[i] = Appended{Outcome: OutcomeInvalid, Event: e, Err: err}
			continue
		}
		out[i] = Appended{Outcome: OutcomeOK, Event: n}
		valid++
	}
	if valid == 0 {
		return out, nil
	}
	res, err := q.Exec(ctx, `UPDATE bus_seq SET n = n + ? WHERE id = 1`, valid)
	if err != nil {
		return nil, err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		if _, err := q.Exec(ctx, `INSERT INTO bus_seq (id, n) VALUES (1, 0) ON CONFLICT (id) DO NOTHING`); err != nil {
			return nil, err
		}
		if _, err := q.Exec(ctx, `UPDATE bus_seq SET n = n + ? WHERE id = 1`, valid); err != nil {
			return nil, err
		}
	}
	var last int64
	if err := q.QueryRow(ctx, `SELECT n FROM bus_seq WHERE id = 1`).Scan(&last); err != nil {
		return nil, err
	}
	next := last - int64(valid) + 1
	received := now.UTC().Truncate(time.Millisecond)
	for i := range out {
		if out[i].Outcome != OutcomeOK {
			continue
		}
		e := out[i].Event
		seq := next
		next++
		var have int64
		var via string
		switch err := q.QueryRow(ctx, `SELECT seq, via FROM bus_events WHERE owner_id = ? AND fingerprint = ?`, e.Owner, e.Fingerprint).Scan(&have, &via); {
		case err == nil:
			old := splitVia(via)
			merged := slices.Compact(slices.Sorted(slices.Values(append(old, e.Via...))))
			if !slices.Equal(merged, old) {
				if _, err := q.Exec(ctx, `UPDATE bus_events SET via = ? WHERE seq = ?`, strings.Join(merged, ","), have); err != nil {
					return nil, err
				}
			}
			e.Seq = have
			out[i] = Appended{Outcome: OutcomeDup, Event: e}
			continue
		case !errors.Is(err, sql.ErrNoRows):
			return nil, err
		}
		mode, err := touchTrigger(ctx, q, e, now)
		if err != nil {
			return nil, err
		}
		if mode == ModeOff {
			out[i] = Appended{Outcome: OutcomeOff, Event: e}
			continue
		}
		e.Seq, e.ID, e.Received = seq, store.NewID(), received
		facts, _ := json.Marshal(e.Facts)
		if _, err := q.Exec(ctx, `INSERT INTO bus_events (`+eventCols+`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			e.Seq, e.ID, e.Owner, e.Org, e.Type, e.Source, e.Connection, e.Ext, e.Fingerprint, store.Ms(e.At), store.Ms(e.Received),
			e.Actor, e.URL, e.Thread, e.Ref, boolInt(e.Mine), string(facts), strings.Join(e.Via, ","), e.Machine, e.Space, e.Visibility); err != nil {
			return nil, err
		}
		out[i].Event = e
	}
	return out, nil
}

// Committed is told after a transaction that ran AppendTx committed with at least one event journaled: the
// dispatcher and the followers wake, as after Append.
func (b *Bus) Committed() {
	b.Wake()
	b.grown()
}
