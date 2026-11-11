package filestore

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"os"
	"strconv"
	"time"
)

// Uploads in parts carry contents bigger than one PUT of a blob takes (MaxFileSize), up to the server's MaxUpload:
//
//	GET    …/uploads                     {partSize, maxSize}: what the store takes (404 on a store without uploads)
//	POST   …/uploads {sha, size}         an upload, or the caller's open one of the same contents with the parts it
//	                                     already has (a broken upload goes on from there); {done} when the room holds them
//	PUT    …/uploads/{id}/parts/{n}?sha= one part: PartSize bytes (the last one the rest), hashing to sha
//	POST   …/uploads/{id}/complete       the parts put together and checked against the upload's sha: a blob of the
//	                                     room like any other
//	DELETE …/uploads/{id}                the upload given up
//
// The caller and the room are the collection's, as for a PUT of a blob. An upload nobody touched for UploadTTL is
// removed with its parts.

const (
	// PartSize is the size of every part but the last.
	PartSize int64 = 8 << 20
	// DefaultMaxUpload is the biggest upload of a store that sets none.
	DefaultMaxUpload int64 = 512 << 20
	// UploadTTL is how long an upload is kept after its last part.
	UploadTTL = 24 * time.Hour
	// MaxOpenUploads is how many uploads a room keeps open at once.
	MaxOpenUploads = 16
)

// ErrTooManyUploads is a room with MaxOpenUploads open.
var ErrTooManyUploads = errors.New("too many uploads under way")

// UploadLimits is what a store takes in parts.
type UploadLimits struct {
	PartSize int64 `json:"partSize"`
	MaxSize  int64 `json:"maxSize"`
}

// UploadRequest opens an upload.
type UploadRequest struct {
	Sha  string `json:"sha"`
	Size int64  `json:"size"`
}

// UploadPart is a part the store has.
type UploadPart struct {
	N    int    `json:"n"`
	Sha  string `json:"sha"`
	Size int64  `json:"size"`
}

// UploadState answers an UploadRequest.
type UploadState struct {
	ID       string       `json:"id,omitempty"`
	PartSize int64        `json:"partSize,omitempty"`
	Parts    []UploadPart `json:"parts,omitempty"`
	Expires  int64        `json:"expires,omitempty"`
	// Done: the room holds the contents already; nothing is to be sent.
	Done bool `json:"done,omitempty"`
}

// Upload is an upload under way as the metadata keeps it.
type Upload struct {
	ID       string
	Member   string
	Sha      string
	Size     int64
	PartSize int64
	Created  int64
	Expires  int64
	Parts    []UploadPart
}

// PartCount is how many parts the contents take.
func (u Upload) PartCount() int { return int((u.Size + u.PartSize - 1) / u.PartSize) }

// PartLen is the size part n must have.
func (u Upload) PartLen(n int) int64 {
	if n == u.PartCount()-1 {
		return u.Size - int64(n)*u.PartSize
	}
	return u.PartSize
}

// ValidUploadID: 32 lowercase hex.
func ValidUploadID(id string) bool {
	if len(id) != 32 {
		return false
	}
	for _, c := range id {
		if !(c >= '0' && c <= '9' || c >= 'a' && c <= 'f') {
			return false
		}
	}
	return true
}

// SetMaxUpload sets the biggest upload in parts (0 or less: DefaultMaxUpload).
func (s *Server) SetMaxUpload(n int64) {
	if n <= 0 {
		n = DefaultMaxUpload
	}
	s.maxUpload.Store(n)
}

func (s *Server) maxUploadSize() int64 {
	if n := s.maxUpload.Load(); n > 0 {
		return n
	}
	return DefaultMaxUpload
}

func (s *Server) clock() time.Time {
	if s.now != nil {
		return s.now()
	}
	return time.Now()
}

func (s *Server) uploadLimits(w http.ResponseWriter, _ *http.Request, _ caller) {
	writeJSON(w, http.StatusOK, UploadLimits{PartSize: PartSize, MaxSize: s.maxUploadSize()})
}

func (s *Server) uploadOpen(w http.ResponseWriter, r *http.Request, c caller) {
	var req UploadRequest
	if err := json.NewDecoder(io.LimitReader(r.Body, 1<<12)).Decode(&req); err != nil || !ValidSha(req.Sha) || req.Size <= 0 {
		http.Error(w, "sha and size expected", http.StatusBadRequest)
		return
	}
	if req.Size > s.maxUploadSize() {
		http.Error(w, fmt.Sprintf("bigger than the store takes (%d bytes)", s.maxUploadSize()), http.StatusRequestEntityTooLarge)
		return
	}
	ctx := r.Context()
	if ok, err := c.store.HasBlob(ctx, req.Sha); err != nil {
		slog.Error("upload: has blob", "err", err)
		http.Error(w, "cannot read", http.StatusInternalServerError)
		return
	} else if ok {
		writeJSON(w, http.StatusOK, UploadState{Done: true})
		return
	}
	now := s.clock()
	c.store.sweepUploads(ctx, now.UnixMilli())
	id := make([]byte, 16)
	_, _ = rand.Read(id)
	u, _, err := c.store.meta.UploadOpen(ctx, Upload{ID: hex.EncodeToString(id), Member: c.member, Sha: req.Sha, Size: req.Size,
		PartSize: PartSize, Created: now.UnixMilli(), Expires: now.Add(UploadTTL).UnixMilli()}, MaxOpenUploads, now.UnixMilli())
	switch {
	case errors.Is(err, ErrTooManyUploads):
		http.Error(w, err.Error(), http.StatusTooManyRequests)
		return
	case err != nil:
		slog.Error("upload: open", "err", err)
		http.Error(w, "cannot store", http.StatusInternalServerError)
		return
	}
	writeJSON(w, http.StatusOK, UploadState{ID: u.ID, PartSize: u.PartSize, Parts: u.Parts, Expires: u.Expires})
}

// upload is the caller's open upload the path names; nil after an answer was written.
func (s *Server) upload(w http.ResponseWriter, r *http.Request, c caller) *Upload {
	id := r.PathValue("id")
	if !ValidUploadID(id) {
		http.NotFound(w, r)
		return nil
	}
	u, err := c.store.meta.UploadGet(r.Context(), id, s.clock().UnixMilli())
	if err != nil {
		slog.Error("upload: get", "err", err)
		http.Error(w, "cannot read", http.StatusInternalServerError)
		return nil
	}
	// Another member's upload is not this caller's to add to or to finish.
	if u == nil || u.Member != c.member {
		http.Error(w, "no such upload", http.StatusNotFound)
		return nil
	}
	return u
}

func (s *Server) uploadPart(w http.ResponseWriter, r *http.Request, c caller) {
	u := s.upload(w, r, c)
	if u == nil {
		return
	}
	n, err := strconv.Atoi(r.PathValue("n"))
	sha := r.URL.Query().Get("sha")
	if err != nil || n < 0 || n >= u.PartCount() || !ValidSha(sha) {
		http.Error(w, "part number and sha expected", http.StatusBadRequest)
		return
	}
	size := u.PartLen(n)
	err = c.store.blobs.PutPart(r.Context(), c.room, u.ID, n, sha, size, http.MaxBytesReader(w, r.Body, size+1))
	var tooBig *http.MaxBytesError
	switch {
	case errors.As(err, &tooBig):
		http.Error(w, "the part is bigger than expected", http.StatusBadRequest)
		return
	case errors.Is(err, ErrBadRequest):
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	case err != nil:
		slog.Error("upload: put part", "err", err)
		http.Error(w, "cannot store", http.StatusInternalServerError)
		return
	}
	if err := c.store.meta.UploadPart(r.Context(), u.ID, UploadPart{N: n, Sha: sha, Size: size}, s.clock().Add(UploadTTL).UnixMilli()); err != nil {
		slog.Error("upload: record part", "err", err)
		http.Error(w, "cannot store", http.StatusInternalServerError)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) uploadComplete(w http.ResponseWriter, r *http.Request, c caller) {
	u := s.upload(w, r, c)
	if u == nil {
		return
	}
	ctx := r.Context()
	have := map[int]bool{}
	for _, p := range u.Parts {
		if p.Size == u.PartLen(p.N) {
			have[p.N] = true
		}
	}
	var missing []int
	for n := 0; n < u.PartCount(); n++ {
		if !have[n] {
			missing = append(missing, n)
		}
	}
	if len(missing) > 0 {
		http.Error(w, fmt.Sprintf("parts missing: %v", missing), http.StatusConflict)
		return
	}
	err := c.store.blobs.PutUpTo(ctx, c.room, u.Sha, &partsReader{ctx: ctx, blobs: c.store.blobs, room: c.room, u: u}, u.Size)
	if errors.Is(err, ErrBadRequest) {
		// The parts do not make the contents announced: they are of no use to anyone, the upload starts over.
		c.store.dropUpload(ctx, u.ID)
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	if err != nil {
		slog.Error("upload: put together", "err", err)
		http.Error(w, "cannot store", http.StatusInternalServerError)
		return
	}
	c.store.dropUpload(ctx, u.ID)
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) uploadCancel(w http.ResponseWriter, r *http.Request, c caller) {
	u := s.upload(w, r, c)
	if u == nil {
		return
	}
	c.store.dropUpload(r.Context(), u.ID)
	w.WriteHeader(http.StatusNoContent)
}

// partsReader reads an upload's parts one after the other, opening each only when the one before is read.
type partsReader struct {
	ctx   context.Context
	blobs BlobStore
	room  string
	u     *Upload
	n     int
	cur   io.ReadCloser
}

func (p *partsReader) Read(b []byte) (int, error) {
	for {
		if p.cur == nil {
			if p.n >= p.u.PartCount() {
				return 0, io.EOF
			}
			rc, err := p.blobs.OpenPart(p.ctx, p.room, p.u.ID, p.n)
			if errors.Is(err, os.ErrNotExist) {
				return 0, fmt.Errorf("%w: part %d is gone", ErrBadRequest, p.n)
			}
			if err != nil {
				return 0, err
			}
			p.cur = rc
		}
		n, err := p.cur.Read(b)
		if err == io.EOF {
			p.cur.Close()
			p.cur, p.n = nil, p.n+1
			if n > 0 {
				return n, nil
			}
			continue
		}
		return n, err
	}
}

// dropUpload removes an upload's parts, then its record.
func (s *Store) dropUpload(ctx context.Context, id string) {
	if err := s.blobs.DeleteParts(ctx, s.room, id); err != nil {
		slog.Warn("upload: the parts were not removed, the upload stays to be removed again", "room", s.room, "err", err)
		return
	}
	if err := s.meta.UploadDrop(ctx, id); err != nil {
		slog.Warn("upload: drop", "room", s.room, "err", err)
	}
}

// sweepUploads removes the room's expired uploads.
func (s *Store) sweepUploads(ctx context.Context, now int64) int {
	ids, err := s.meta.UploadsExpired(ctx, now)
	if err != nil {
		slog.Warn("upload: expired uploads", "room", s.room, "err", err)
		return 0
	}
	for _, id := range ids {
		s.dropUpload(ctx, id)
	}
	return len(ids)
}

// SweepUploads removes the expired uploads of every room, at most once an hour and by one replica at a time.
func (s *Server) SweepUploads(ctx context.Context) int {
	now := s.clock()
	if last := s.lastSweep.Load(); last != 0 && now.Sub(time.UnixMilli(last)) < time.Hour {
		return 0
	}
	s.lastSweep.Store(now.UnixMilli())
	unlock, ok, err := s.meta.TryLock(ctx, "uploads")
	if err != nil || !ok {
		return 0
	}
	defer unlock()
	rooms, err := s.meta.Rooms(ctx)
	if err != nil {
		slog.Warn("upload sweep: rooms", "err", err)
		return 0
	}
	swept := 0
	for _, room := range rooms {
		if ctx.Err() != nil {
			break
		}
		st, err := s.Room(ctx, room)
		if err != nil {
			continue
		}
		swept += st.sweepUploads(ctx, now.UnixMilli())
	}
	return swept
}
