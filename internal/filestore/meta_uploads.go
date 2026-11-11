package filestore

import (
	"context"
	"database/sql"
	"errors"
)

const uploadColumns = `id, member, sha, size, part_size, created, expires`

func scanUpload(row interface{ Scan(...any) error }) (*Upload, error) {
	var u Upload
	if err := row.Scan(&u.ID, &u.Member, &u.Sha, &u.Size, &u.PartSize, &u.Created, &u.Expires); err != nil {
		return nil, err
	}
	return &u, nil
}

func (s *sqlRoom) uploadParts(ctx context.Context, u *Upload) error {
	rows, err := s.db.QueryContext(ctx, s.q(`SELECT n, sha, size FROM upload_parts WHERE upload = ? ORDER BY n`), u.ID)
	if err != nil {
		return err
	}
	defer rows.Close()
	u.Parts = []UploadPart{}
	for rows.Next() {
		var p UploadPart
		if err := rows.Scan(&p.N, &p.Sha, &p.Size); err != nil {
			return err
		}
		u.Parts = append(u.Parts, p)
	}
	return rows.Err()
}

func (s *sqlRoom) UploadOpen(ctx context.Context, u Upload, maxOpen int, now int64) (Upload, bool, error) {
	if err := s.mu.lock(ctx); err != nil {
		return Upload{}, false, err
	}
	defer s.mu.unlock()
	row := s.db.QueryRowContext(ctx, s.q(`SELECT `+uploadColumns+` FROM uploads
		WHERE member = ? AND sha = ? AND size = ? AND part_size = ? AND expires > ? ORDER BY created DESC LIMIT 1`),
		u.Member, u.Sha, u.Size, u.PartSize, now)
	switch got, err := scanUpload(row); {
	case err == nil:
		if err := s.uploadParts(ctx, got); err != nil {
			return Upload{}, false, err
		}
		return *got, false, nil
	case !errors.Is(err, sql.ErrNoRows):
		return Upload{}, false, err
	}
	var open int
	if err := s.db.QueryRowContext(ctx, s.q(`SELECT COUNT(*) FROM uploads WHERE expires > ?`), now).Scan(&open); err != nil {
		return Upload{}, false, err
	}
	if open >= maxOpen {
		return Upload{}, false, ErrTooManyUploads
	}
	if _, err := s.db.ExecContext(ctx, s.q(`INSERT INTO uploads (`+uploadColumns+`) VALUES (?, ?, ?, ?, ?, ?, ?)`),
		u.ID, u.Member, u.Sha, u.Size, u.PartSize, u.Created, u.Expires); err != nil {
		return Upload{}, false, err
	}
	u.Parts = []UploadPart{}
	return u, true, nil
}

func (s *sqlRoom) UploadGet(ctx context.Context, id string, now int64) (*Upload, error) {
	row := s.db.QueryRowContext(ctx, s.q(`SELECT `+uploadColumns+` FROM uploads WHERE id = ? AND expires > ?`), id, now)
	u, err := scanUpload(row)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return u, s.uploadParts(ctx, u)
}

func (s *sqlRoom) UploadPart(ctx context.Context, id string, p UploadPart, expires int64) error {
	if _, err := s.db.ExecContext(ctx, s.q(`INSERT INTO upload_parts (upload, n, sha, size) VALUES (?, ?, ?, ?)
		ON CONFLICT (upload, n) DO UPDATE SET sha = excluded.sha, size = excluded.size`), id, p.N, p.Sha, p.Size); err != nil {
		return err
	}
	_, err := s.db.ExecContext(ctx, s.q(`UPDATE uploads SET expires = ? WHERE id = ? AND expires < ?`), expires, id, expires)
	return err
}

func (s *sqlRoom) UploadDrop(ctx context.Context, id string) error {
	if _, err := s.db.ExecContext(ctx, s.q(`DELETE FROM upload_parts WHERE upload = ?`), id); err != nil {
		return err
	}
	_, err := s.db.ExecContext(ctx, s.q(`DELETE FROM uploads WHERE id = ?`), id)
	return err
}

func (s *sqlRoom) UploadsExpired(ctx context.Context, now int64) ([]string, error) {
	rows, err := s.db.QueryContext(ctx, s.q(`SELECT id FROM uploads WHERE expires <= ? ORDER BY expires LIMIT 500`), now)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		out = append(out, id)
	}
	return out, rows.Err()
}
