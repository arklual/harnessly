package store

import (
	"context"
	"database/sql"
	"errors"
	"time"
)

// ErrFenced is what a write guarded by a fencing token answers when a newer owner holds the machine's link.
var ErrFenced = errors.New("store: the link is held by a newer owner")

// LinkDir is a directory of links: machine_links for the machines' agents, device_links for the desktop shells that
// dial the hub as devices (HRN-1900). Both tables have the same shape; the key column differs.
type LinkDir struct {
	s     Store
	table string
	key   string
}

// Links is the machines' directory (machine_links).
func (s Store) Links() LinkDir { return LinkDir{s: s, table: "machine_links", key: "machine_id"} }

// DeviceLinks is the devices' directory (device_links).
func (s Store) DeviceLinks() LinkDir { return LinkDir{s: s, table: "device_links", key: "device_id"} }

// LinkRow is who holds a machine's link now.
type LinkRow struct {
	MachineID  string
	Owner      string
	Addr       string
	Fence      int64
	LeaseUntil time.Time
}

// AcquireLink makes owner the holder of the machine's link and returns the new fencing token, greater than every token
// given before. The machine dialed this replica, so the dial wins over a lease another replica still holds: that one
// learns it lost on its next renewal or guarded write.
func (d LinkDir) AcquireLink(ctx context.Context, id, owner, addr string, now time.Time, ttl time.Duration) (int64, error) {
	var fence int64
	err := d.s.q.QueryRow(ctx, `INSERT INTO `+d.table+` (`+d.key+`, owner, addr, fence, lease_until, updated_at)
VALUES (?, ?, ?, 1, ?, ?)
ON CONFLICT (`+d.key+`) DO UPDATE SET owner = excluded.owner, addr = excluded.addr, fence = `+d.table+`.fence + 1,
  lease_until = excluded.lease_until, updated_at = excluded.updated_at
RETURNING fence`, id, owner, addr, Ms(now.Add(ttl)), Ms(now)).Scan(&fence)
	return fence, err
}

// RenewLink extends the lease; false when the holder is no longer owner with this fence.
func (d LinkDir) RenewLink(ctx context.Context, id, owner string, fence int64, now time.Time, ttl time.Duration) (bool, error) {
	res, err := d.s.q.Exec(ctx, `UPDATE `+d.table+` SET lease_until = ?, updated_at = ? WHERE `+d.key+` = ? AND owner = ? AND fence = ?`,
		Ms(now.Add(ttl)), Ms(now), id, owner, fence)
	if err != nil {
		return false, err
	}
	n, _ := res.RowsAffected()
	return n == 1, nil
}

// ReleaseLink gives the link up; it does nothing when a newer owner holds it. The row stays, so the fence only grows.
func (d LinkDir) ReleaseLink(ctx context.Context, id, owner string, fence int64, now time.Time) error {
	_, err := d.s.q.Exec(ctx, `UPDATE `+d.table+` SET owner = '', addr = '', lease_until = 0, updated_at = ? WHERE `+d.key+` = ? AND owner = ? AND fence = ?`,
		Ms(now), id, owner, fence)
	return err
}

// LinkOf is the live holder of the link: false when nobody holds it or the lease has run out.
func (d LinkDir) LinkOf(ctx context.Context, id string, now time.Time) (LinkRow, bool, error) {
	var r LinkRow
	var lease int64
	err := d.s.q.QueryRow(ctx, `SELECT `+d.key+`, owner, addr, fence, lease_until FROM `+d.table+` WHERE `+d.key+` = ? AND owner <> '' AND lease_until > ?`,
		id, Ms(now)).Scan(&r.MachineID, &r.Owner, &r.Addr, &r.Fence, &lease)
	if errors.Is(err, sql.ErrNoRows) {
		return LinkRow{}, false, nil
	}
	r.LeaseUntil = time.UnixMilli(lease).UTC()
	return r, err == nil, err
}

// LinkLeftSince says whether the link ended after since: given up by its holder (a replica that stops asks its
// machines to dial another one) or with its lease run out, and nobody holds it now. Such a machine is likely on its
// way to another replica within a second.
func (d LinkDir) LinkLeftSince(ctx context.Context, id string, since, now time.Time) (bool, error) {
	var one int
	err := d.s.q.QueryRow(ctx, `SELECT 1 FROM `+d.table+` WHERE `+d.key+` = ? AND (
  (owner = '' AND updated_at > ?) OR (owner <> '' AND lease_until > ? AND lease_until <= ?))`,
		id, Ms(since), Ms(since), Ms(now)).Scan(&one)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	return err == nil, err
}

// LiveLinks lists the links with a live lease.
func (d LinkDir) LiveLinks(ctx context.Context, now time.Time) ([]LinkRow, error) {
	rows, err := d.s.q.Query(ctx, `SELECT `+d.key+`, owner, addr, fence, lease_until FROM `+d.table+` WHERE owner <> '' AND lease_until > ? ORDER BY `+d.key, Ms(now))
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []LinkRow
	for rows.Next() {
		var r LinkRow
		var lease int64
		if err := rows.Scan(&r.MachineID, &r.Owner, &r.Addr, &r.Fence, &lease); err != nil {
			return nil, err
		}
		r.LeaseUntil = time.UnixMilli(lease).UTC()
		out = append(out, r)
	}
	return out, rows.Err()
}

// The machines' directory, as the callers before HRN-1900 name it.

func (s Store) AcquireLink(ctx context.Context, machineID, owner, addr string, now time.Time, ttl time.Duration) (int64, error) {
	return s.Links().AcquireLink(ctx, machineID, owner, addr, now, ttl)
}

func (s Store) RenewLink(ctx context.Context, machineID, owner string, fence int64, now time.Time, ttl time.Duration) (bool, error) {
	return s.Links().RenewLink(ctx, machineID, owner, fence, now, ttl)
}

func (s Store) ReleaseLink(ctx context.Context, machineID, owner string, fence int64, now time.Time) error {
	return s.Links().ReleaseLink(ctx, machineID, owner, fence, now)
}

func (s Store) LinkOf(ctx context.Context, machineID string, now time.Time) (LinkRow, bool, error) {
	return s.Links().LinkOf(ctx, machineID, now)
}

func (s Store) LinkLeftSince(ctx context.Context, machineID string, since, now time.Time) (bool, error) {
	return s.Links().LinkLeftSince(ctx, machineID, since, now)
}

func (s Store) LiveLinks(ctx context.Context, now time.Time) ([]LinkRow, error) {
	return s.Links().LiveLinks(ctx, now)
}

// heldBy is the guard of a write: the machine's link row still names this owner and fence.
const heldBy = `EXISTS (SELECT 1 FROM machine_links WHERE machine_id = ? AND owner = ? AND fence = ?)`

// TouchMachineFenced is TouchMachine that does nothing, and says ErrFenced, when the caller's fence is old.
func (s Store) TouchMachineFenced(ctx context.Context, id string, at time.Time, owner string, fence int64) error {
	return s.fenced(s.q.Exec(ctx, `UPDATE machines SET last_seen_at = ? WHERE id = ? AND `+heldBy, Ms(at), id, id, owner, fence))
}

// UpdateMachineHelloFenced is UpdateMachineHello guarded the same way.
func (s Store) UpdateMachineHelloFenced(ctx context.Context, m Machine, owner string, fence int64) error {
	return s.fenced(s.q.Exec(ctx, `UPDATE machines SET hostname = ?, os = ?, arch = ?, unix_user = ?, agent_version = ? WHERE id = ? AND `+heldBy,
		m.Hostname, m.OS, m.Arch, m.UnixUser, m.AgentVersion, m.ID, m.ID, owner, fence))
}

// UpdateMachineInfoFenced is UpdateMachineInfo guarded the same way.
func (s Store) UpdateMachineInfoFenced(ctx context.Context, id, info, owner string, fence int64) error {
	return s.fenced(s.q.Exec(ctx, `UPDATE machines SET info = ? WHERE id = ? AND `+heldBy, info, id, id, owner, fence))
}

func (s Store) fenced(res sql.Result, err error) error {
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return ErrFenced
	}
	return nil
}

// LinkHeld says whether owner still holds the machine's link with this fencing token and an unexpired lease.
func (s Store) LinkHeld(ctx context.Context, machineID, owner string, fence int64, now time.Time) bool {
	row, ok, err := s.LinkOf(ctx, machineID, now)
	return err == nil && ok && row.Owner == owner && row.Fence == fence
}
