// Package designrender is the hub's queue of the design pictures its render worker draws (HRN-1798,
// docs/hub/render-worker.md). While a project's machine is off, the library's pictures come from the store; a board
// whose picture the store lacks, or whose picture is older than the project's newest revision, is queued here. The
// worker (`harnessly render-worker`, a pod of the hub with Chromium) claims a job, opens the board from the store at the
// job's address and sends the picture back, which goes into the space's thumbs collection like one the machine drew.
// Nothing here needs the project's machine.
package designrender

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/hex"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/ly-solutions/harnessly/internal/filestore"
	"github.com/ly-solutions/harnessly/internal/hub/httpx"
	"github.com/ly-solutions/harnessly/internal/hub/store"
)

// The worker's routes on the hub, with its bearer token (HUB_RENDER_TOKEN).
const (
	ClaimPath = "/agent/render/claim"
	DonePath  = "/agent/render/done"
)

// KindThumb is a board's gallery picture.
const KindThumb = "thumb"

// KindCover is a project's cover: its first board drawn like a picture and kept in the covers collection, as the
// machine's check keeps the shot of the first board (design.CoverFile).
const KindCover = "cover"

const (
	// claimWait is how long a claim waits for a job before it answers that there is none.
	claimWait = 20 * time.Second
	// leaseFor is how long a claimed job is the worker's; one not answered by then is given out again.
	leaseFor = 2 * time.Minute
	// maxAttempts: a job that failed so many times is left failed until the project changes again.
	maxAttempts = 3
	// keepFor: finished rows and rows no worker took are dropped after it.
	keepFor = 24 * time.Hour
	// MaxBoardLen caps a job's board path (design.LimitBoardPath).
	MaxBoardLen = 512
)

// Room is a space's thumbs collection as the hub writes it (filestore.Store).
type Room interface {
	Current(ctx context.Context, path string) (*filestore.Entry, error)
	PutBlob(ctx context.Context, sha string, r io.Reader) error
	Commit(ctx context.Context, req filestore.CommitRequest, machine string) (*filestore.Entry, bool, error)
}

// Rooms opens a space's thumbs collection.
type Rooms func(ctx context.Context, spaceID string) (Room, error)

// Job is a picture to draw.
type Job struct {
	ID        string `json:"id"`
	SpaceID   string `json:"-"`
	MachineID string `json:"-"`
	OwnerID   string `json:"-"`
	// Prefix is the platform prefix of the machine's routes (/api/<name>) the board's address is under.
	Prefix  string `json:"-"`
	Project string `json:"project"`
	Board   string `json:"board"`
	Kind    string `json:"kind"`
	Rev     int64  `json:"rev"`
	// BoardW and BoardH are the board's own size when the project says it (0 otherwise): the worker draws at it.
	BoardW int `json:"boardW,omitempty"`
	BoardH int `json:"boardH,omitempty"`
	// Path is the address the worker opens on the hub, relative to it: the board in the store under a key of the
	// project's owner, minted when the job is claimed.
	Path string `json:"path"`
}

// Locate is the hub's address of a job's board under a live key of its owner, relative to the hub; "" when it cannot
// be made (the hub has no key, or the person or project is gone).
type Locate func(j Job) string

// Service is the queue. A nil *Service queues nothing.
type Service struct {
	db     *store.DB
	thumbs Rooms
	covers Rooms
	locate Locate
	token  string
	now    func() time.Time
	log    *slog.Logger

	mu   sync.Mutex
	wake chan struct{}
	gc   time.Time
}

// New makes the queue; nil without a token (no worker is set up, so nothing is queued).
func New(db *store.DB, thumbs Rooms, locate Locate, token string, now func() time.Time, log *slog.Logger) *Service {
	if db == nil || thumbs == nil || locate == nil || strings.TrimSpace(token) == "" {
		return nil
	}
	if now == nil {
		now = time.Now
	}
	if log == nil {
		log = slog.Default()
	}
	return &Service{db: db, thumbs: thumbs, locate: locate, token: strings.TrimSpace(token), now: now, log: log, wake: make(chan struct{})}
}

// UseCovers gives the queue the spaces' covers collections: without them no cover is queued.
func (s *Service) UseCovers(r Rooms) {
	if s != nil {
		s.covers = r
	}
}

// On tells whether the hub has a worker to draw for it.
func (s *Service) On() bool { return s != nil }

// Want queues a picture unless the same board at the same revision is already queued or drawn.
func (s *Service) Want(ctx context.Context, j Job) error {
	if s == nil {
		return nil
	}
	if j.SpaceID == "" || j.MachineID == "" || j.OwnerID == "" || j.Project == "" || j.Board == "" ||
		!strings.HasPrefix(j.Prefix, "/api/") || len(j.Board) > MaxBoardLen {
		return errors.New("designrender: an incomplete job")
	}
	if j.Kind == "" {
		j.Kind = KindThumb
	}
	if j.Kind != KindThumb && (j.Kind != KindCover || s.covers == nil) {
		return nil
	}
	now := s.now().UnixMilli()
	res, err := s.db.Exec(ctx, `INSERT INTO design_render_jobs (id, space_id, project_id, board, kind, rev, machine_id, owner_id,
		prefix, board_w, board_h, state, attempts, lease_ms, error, created_ms, updated_ms)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', 0, 0, '', ?, ?) ON CONFLICT DO NOTHING`,
		newID(), j.SpaceID, j.Project, j.Board, j.Kind, j.Rev, j.MachineID, j.OwnerID, j.Prefix, j.BoardW, j.BoardH, now, now)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n > 0 {
		s.nudge()
	}
	return nil
}

func (s *Service) nudge() {
	s.mu.Lock()
	close(s.wake)
	s.wake = make(chan struct{})
	s.mu.Unlock()
}

func (s *Service) waiter() <-chan struct{} {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.wake
}

// authorized: the request carries the worker's token.
func (s *Service) authorized(r *http.Request) bool {
	got, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	return ok && subtle.ConstantTimeCompare([]byte(strings.TrimSpace(got)), []byte(s.token)) == 1
}

// ServeClaim is POST ClaimPath: the next job, waiting up to claimWait for one; 204 when there is none.
func (s *Service) ServeClaim(w http.ResponseWriter, r *http.Request) error {
	if !s.authorized(r) {
		return httpx.New(http.StatusUnauthorized, "unauthorized", "Нужен токен воркера рендера")
	}
	ctx := r.Context()
	deadline := time.NewTimer(claimWait)
	defer deadline.Stop()
	for {
		wake := s.waiter()
		j, err := s.claim(ctx)
		if err != nil {
			return err
		}
		if j != nil {
			httpx.WriteJSON(w, http.StatusOK, j)
			return nil
		}
		select {
		case <-ctx.Done():
			return nil
		case <-deadline.C:
			httpx.NoContent(w)
			return nil
		case <-wake:
		case <-time.After(3 * time.Second): // a job queued on another replica
		}
	}
}

// claim takes the oldest job that is queued or whose worker went quiet; nil when there is none.
func (s *Service) claim(ctx context.Context) (*Job, error) {
	now := s.now()
	s.sweep(ctx, now)
	for range 5 {
		var j Job
		err := s.db.QueryRow(ctx, `SELECT id, space_id, project_id, board, kind, rev, machine_id, owner_id, prefix, board_w, board_h
			FROM design_render_jobs WHERE (state = 'queued' OR (state = 'claimed' AND lease_ms < ?)) AND attempts < ?
			ORDER BY created_ms LIMIT 1`, now.UnixMilli(), maxAttempts).
			Scan(&j.ID, &j.SpaceID, &j.Project, &j.Board, &j.Kind, &j.Rev, &j.MachineID, &j.OwnerID, &j.Prefix, &j.BoardW, &j.BoardH)
		if errors.Is(err, sql.ErrNoRows) {
			return nil, nil
		}
		if err != nil {
			return nil, err
		}
		j.Path = s.locate(j)
		if j.Path == "" {
			// Nothing to open it at: the job is dropped rather than given out again and again.
			if _, err := s.db.Exec(ctx, `UPDATE design_render_jobs SET state = 'failed', error = 'no address', updated_ms = ?
				WHERE id = ?`, now.UnixMilli(), j.ID); err != nil {
				return nil, err
			}
			continue
		}
		res, err := s.db.Exec(ctx, `UPDATE design_render_jobs SET state = 'claimed', attempts = attempts + 1, lease_ms = ?,
			updated_ms = ? WHERE id = ? AND (state = 'queued' OR (state = 'claimed' AND lease_ms < ?))`,
			now.Add(leaseFor).UnixMilli(), now.UnixMilli(), j.ID, now.UnixMilli())
		if err != nil {
			return nil, err
		}
		if n, _ := res.RowsAffected(); n == 1 {
			return &j, nil
		}
		// Another replica took it first: look again.
	}
	return nil, nil
}

// sweep drops, at most once a minute, the rows that are done with and those no worker took for a day.
func (s *Service) sweep(ctx context.Context, now time.Time) {
	s.mu.Lock()
	due := now.Sub(s.gc) > time.Minute
	if due {
		s.gc = now
	}
	s.mu.Unlock()
	if !due {
		return
	}
	if _, err := s.db.Exec(ctx, `DELETE FROM design_render_jobs WHERE updated_ms < ? AND (state <> 'claimed' OR lease_ms < ?)`,
		now.Add(-keepFor).UnixMilli(), now.UnixMilli()); err != nil {
		s.log.Warn("designrender: old jobs were not dropped", "error", err)
	}
}

// ServeDone is POST DonePath?id=<job>[&error=<why>]: the picture of a claimed job (image/jpeg), or why it was not drawn.
func (s *Service) ServeDone(w http.ResponseWriter, r *http.Request) error {
	if !s.authorized(r) {
		return httpx.New(http.StatusUnauthorized, "unauthorized", "Нужен токен воркера рендера")
	}
	ctx := r.Context()
	id := r.URL.Query().Get("id")
	var j Job
	var state string
	var attempts int
	err := s.db.QueryRow(ctx, `SELECT space_id, project_id, board, kind, state, attempts FROM design_render_jobs WHERE id = ?`, id).
		Scan(&j.SpaceID, &j.Project, &j.Board, &j.Kind, &state, &attempts)
	if errors.Is(err, sql.ErrNoRows) {
		return httpx.New(http.StatusNotFound, "not_found", "Задачи нет")
	}
	if err != nil {
		return err
	}
	if state != "claimed" {
		return httpx.Conflict("not_claimed", "Задача не выдана воркеру")
	}
	if why := r.URL.Query().Get("error"); why != "" {
		next := "queued"
		if attempts >= maxAttempts {
			next = "failed"
		}
		s.log.Warn("designrender: a picture was not drawn", "project", j.Project, "board", j.Board, "error", why)
		return s.finish(ctx, w, id, next, why)
	}
	data, err := io.ReadAll(io.LimitReader(r.Body, filestore.MaxThumbBytes+1))
	if err != nil {
		return err
	}
	if len(data) == 0 || len(data) > filestore.MaxThumbBytes || !bytes.HasPrefix(data, []byte{0xff, 0xd8, 0xff}) {
		return httpx.Invalid("body", "Нужна картинка JPEG до 1 МБ")
	}
	put := s.putThumb
	if j.Kind == KindCover {
		put = s.putCover
	}
	if err := put(ctx, j, data); err != nil {
		return err
	}
	return s.finish(ctx, w, id, "done", "")
}

func (s *Service) finish(ctx context.Context, w http.ResponseWriter, id, state, why string) error {
	if len(why) > 500 {
		why = why[:500]
	}
	if _, err := s.db.Exec(ctx, `UPDATE design_render_jobs SET state = ?, error = ?, lease_ms = 0, updated_ms = ? WHERE id = ?`,
		state, why, s.now().UnixMilli(), id); err != nil {
		return err
	}
	httpx.NoContent(w)
	return nil
}

// putThumb writes the picture into the space's thumbs collection, over the one there.
func (s *Service) putThumb(ctx context.Context, j Job, data []byte) error {
	path := filestore.ThumbPath(j.Project, j.Board)
	if !(filestore.Thumbs{}).Synced(path) {
		return httpx.Invalid("board", "Такой доски нет")
	}
	return s.put(ctx, s.thumbs, j.SpaceID, path, data)
}

// putCover writes the picture of the project's first board into the space's covers collection, over the one there.
func (s *Service) putCover(ctx context.Context, j Job, data []byte) error {
	path := filestore.CoverPath(j.Project)
	if s.covers == nil || !(filestore.Covers{}).Synced(path) {
		return httpx.Invalid("project", "Обложку этого проекта не пишут")
	}
	return s.put(ctx, s.covers, j.SpaceID, path, data)
}

// put writes data at path of a space's collection, over the file there.
func (s *Service) put(ctx context.Context, rooms Rooms, spaceID, path string, data []byte) error {
	room, err := rooms(ctx, spaceID)
	if err != nil {
		return err
	}
	sum := sha256.Sum256(data)
	sha := hex.EncodeToString(sum[:])
	if err := room.PutBlob(ctx, sha, bytes.NewReader(data)); err != nil {
		return err
	}
	for range 3 {
		cur, err := room.Current(ctx, path)
		if err != nil {
			return err
		}
		var base int64
		if cur != nil {
			base = cur.Rev
		}
		_, conflict, err := room.Commit(ctx, filestore.CommitRequest{Path: path, Base: base, Sha: sha, Size: int64(len(data)), Author: "render"}, "hub-render")
		if err != nil {
			return err
		}
		if !conflict {
			return nil
		}
	}
	return httpx.Conflict("busy", "Картинку доски пишут одновременно")
}

func newID() string {
	var b [12]byte
	_, _ = rand.Read(b[:])
	return hex.EncodeToString(b[:])
}
