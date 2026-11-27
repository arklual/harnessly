package sources

import (
	"context"
	"database/sql"
	"errors"
	"fmt"

	"github.com/ly-solutions/harnessly/internal/hub/eventbus"
	"github.com/ly-solutions/harnessly/internal/hub/store"
	"github.com/ly-solutions/harnessly/internal/hubproto"
)

// Commit applies one frame of a source sent by machine, in one transaction (docs/hub/sources.md, «Коммит»):
//
//  1. the binding, locked: another machine or another epoch is not_holder;
//  2. the source's state, locked: seq = base applies it, seq = base+1 with the same commit id is a duplicate, anything
//     else a conflict with the hub's seq and state;
//  3. the events, last, through AppendTx: the owner, the organization, the space, the connection, the source and the
//     machine come from the binding, never from the frame; each event has an outcome of its own.
//
// An error is the database's: the machine sends the same frame again.
func (s *Service) Commit(ctx context.Context, machine string, c hubproto.Commit) (hubproto.CommitResult, error) {
	res := hubproto.CommitResult{Source: c.Source, CommitID: c.CommitID}
	if len(c.Events) > hubproto.CommitEventsMax || len(c.State.Memo) > hubproto.MemoMax || c.CommitID == "" ||
		c.CommitID != hubproto.CommitID(c.BaseSeq, c.Events, c.State) {
		res.Result, res.Error = hubproto.CommitInvalid, "a frame of at most 50 events, a memo of at most 64 KiB and its own commit id"
		s.stats.count(&s.stats.commits, res.Result, 1)
		return res, nil
	}
	var journaled bool
	err := s.db.TxRetry(ctx, func(st store.Store) error {
		q := st.Q()
		res = hubproto.CommitResult{Source: c.Source, CommitID: c.CommitID}
		journaled = false
		b, err := readBinding(ctx, q, c.Connection, forUpdate(s.db))
		if err != nil {
			return err
		}
		if b.Machine == "" || b.Machine != machine || b.Epoch != c.Epoch {
			res.Result = hubproto.CommitNotHolder
			return nil
		}
		conn, err := scanConnection(q.QueryRow(ctx, `SELECT `+connCols+` FROM connections WHERE id = ?`, c.Connection))
		if err != nil {
			return err
		}
		if !conn.Managed {
			res.Result = hubproto.CommitNotHolder
			return nil
		}
		var startMode string
		switch err := q.QueryRow(ctx, `SELECT start_mode FROM sources WHERE id = ? AND connection_id = ?`, c.Source, c.Connection).Scan(&startMode); {
		case errors.Is(err, sql.ErrNoRows):
			res.Result, res.Error = hubproto.CommitInvalid, "the source is not the connection's"
			return nil
		case err != nil:
			return err
		}
		cur, err := s.readState(ctx, q, c.Source, true)
		if err != nil {
			return err
		}
		switch {
		case cur.Seq == c.BaseSeq:
		case cur.Seq == c.BaseSeq+1 && cur.LastCommitID == c.CommitID:
			res.Result, res.Seq = hubproto.CommitDuplicate, cur.Seq
			return nil
		default:
			res.Result, res.Seq, res.State = hubproto.CommitConflict, cur.Seq, &cur
			return nil
		}
		evs := make([]eventbus.Event, len(c.Events))
		for i, e := range c.Events {
			evs[i] = eventbus.Event{
				Owner: conn.Owner, Org: conn.Org, Space: conn.Space, Connection: conn.ID, Source: busSource(conn), Machine: b.Machine,
				StartMode: startMode, Type: e.Type, Ext: e.Ext, At: e.At, Actor: e.Actor, URL: e.URL, Thread: e.Thread, Ref: e.Ref,
				Mine: e.Mine, Facts: e.Facts, Via: []string{eventbus.ViaConnector},
			}
		}
		var skips int64
		res.Outcomes = make([]string, len(evs))
		if len(evs) > 0 {
			if s.bus == nil {
				return errors.New("sources: the hub has no event bus")
			}
			got, err := s.bus.AppendTx(ctx, q, evs)
			if err != nil {
				return err
			}
			for i, a := range got {
				res.Outcomes[i] = a.Outcome
				switch a.Outcome {
				case eventbus.OutcomeInvalid:
					skips++
					s.log.Info("an event of a commit skipped", "source", c.Source, "type", evs[i].Type, "error", a.Err)
				case eventbus.OutcomeOK:
					journaled = true
				}
			}
		}
		now := store.Ms(s.now())
		if _, err := q.Exec(ctx, `UPDATE source_state SET seq = ?, last_commit_id = ?, cursor = ?, memo = ?, skips = skips + ?, last_ok = ?, last_error = '', updated_at = ? WHERE source_id = ?`,
			c.BaseSeq+1, c.CommitID, c.State.Cursor, s.memo.seal(conn.Owner, c.Source, c.State.Memo), skips, now, now, c.Source); err != nil {
			return err
		}
		res.Result, res.Seq = hubproto.CommitOK, c.BaseSeq+1
		return nil
	})
	if err != nil {
		return hubproto.CommitResult{}, fmt.Errorf("commit of %s: %w", c.Source, err)
	}
	s.stats.count(&s.stats.commits, res.Result, 1)
	for _, o := range res.Outcomes {
		s.stats.count(&s.stats.events, o, 1)
	}
	if journaled {
		s.bus.Committed()
	}
	return res, nil
}
