# Replication of a machine's data over the link

A machine owns several kinds of data the hub keeps a copy of (the register is `internal/hub/store/owners.go`,
[data-owners.md](data-owners.md)). This page is how each of them reaches the hub, and the one protocol they move to.
The map in code is `repl.Kinds` (`internal/hub/repl/kinds.go`); a test fails when a kind the register gives to the
machine has no transport there.

## Map: kind → how it travels now

| Kind (register) | Transport | Wire | Cursor / ack | Retry | When the hub is behind |
|---|---|---|---|---|---|
| chat history, live events (`history.events`) | **batches** (old: event) | `repl.batch` + `repl.ack`; inside, `history.ack` of the channel | the channel's epoch and seq (`history_cursors`) + the batch number | go-back-N from the oldest unacknowledged batch, pause 1 s doubling to 1 min | the agent holds the batch (window 32); old agents: frame dropped from the bulk queue, `history.start` again |
| chat history, backfill (`history.backfill`) | **batches** (old: event) | `repl.batch` + `repl.ack` | the walk cursor of each chat (`history.start.pending`) + the batch number | same as above; old agents: none (a page not stored was lost) | the backfill goroutine waits for room up to 1 min; old agents: dropped |
| spend (`usage`) | pull | `usage.available` → `usage.read` → `usage.ack` | `ingest_cursors` (epoch, seq) | a failed pull is tried again after the same pause (1 s doubling to 1 min) | the outbox waits on the machine |
| agent memory | HTTP | `/agent/memory/pull`, `/agent/memory/put` signed by the machine | per note revision | the machine's own timer | — |
| chat attachments | HTTP | the page puts the bytes into the hub (`/uploads/blobs`, `/uploads/refs`) | sha256 | the page | — |
| what a machine reports about itself | event | `hello`, `metrics.sample`, `env.state`, `env.run`, `restart` | the last report replaces the one before | none; the next report | the event queue; a link whose events nobody takes is closed |
| designs | event | `design`, `design.access` | none | none | the event queue |

## The protocol (`hubproto.FeatureRepl`)

1. The agent says `repl` in its `hello` features.
2. The hub answers `repl.start {window, kinds}` before `history.start`. From then on the agent sends each named kind as
   `{"event":"repl.batch","kind","seq","data"}`, where `seq` counts the kind's batches on this link from 1 and `data`
   is the payload of the old event as it was (`HistoryEvents`, `HistoryBackfill`).
3. The hub handles the batches of a link in order. It stores batch `seq = done+1` and answers
   `repl.ack {kind, seq}`; a batch stored before is acknowledged again; a batch after a hole is not stored (the order
   holds, the agent sends from the hole when its ack does not come). A batch the hub could not store gets
   `repl.ack {kind, seq: done, retry: true}`; a batch that can never be stored is acknowledged and skipped.
4. The agent keeps at most `window` batches of a kind unacknowledged. Live events never wait (they run under the
   replica's lock; the channel's own `history.ack` sends them again); a page of the backfill waits for room up to a
   minute. Unacknowledged batches go again from the oldest after 10 s, and after the hub's retry with a pause of
   1 s doubling up to 1 min.
5. A new link, or a new `repl.start`, numbers every kind from 1 again.

With the window, a compliant agent never fills the hub's bulk queue, so nothing is dropped there. If a batch is
dropped anyway, the hub does not call `history.start` again for that link: the hole is sent again by the agent.

## Compatibility

The protocol is chosen per link by the features in `hello`:

- new agent, new hub: batches;
- new agent, old hub: no `repl.start` comes, the agent sends `history.events` and `history.backfill` as before;
- old agent, new hub: the agent does not say `repl`, the hub takes the old events (bulk queue, drop, `history.start`
  after a drop) as before.

## Lag

`harnessly_hub_repl_lag_seconds{kind}` is the age of the oldest data of a kind the hub was sent (or told of) and has
not stored yet: for batches, since the oldest batch not stored was read; for old history frames, the age of the oldest
frame of the bulk queue; for spend, the longest wait of a machine's outbox. Every kind of the map with a lag is written,
at 0 while nothing waits. `harnessly_hub_repl_batches_total{kind,result}` counts batches by `stored`, `retry`,
`duplicate`, `gap` and `bad`.

The older gauges (`history_lag_seconds`, `usage_lag_seconds`) stay until the dashboards move.

## Next kinds

Not moved yet, in order: agent memory (HTTP today, would gain the window and the lag), what a machine reports about
itself (events: lost on a full queue), designs (events), documents' events (`doc.publish`, `doc.acl`), automation
results. Each moves by adding its handler to the hub's receiver and its kind to the agent's `repl.start` list.
