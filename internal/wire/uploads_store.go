package wire

import (
	"context"
	"crypto/sha256"
	"encoding/base32"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"mime"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
)

// An upload the page put into the hub's store while the machine was off (HRN-879, docs/hub/history.md): when the
// machine is back, the page asks it to take its copy from there before the queued message goes,
//
//	POST /uploads/from-store {sha256, name, type} → the AttachmentRef
//
// and the machine reads the bytes from its space's `uploads` collection, checks they hash to the name and keeps them as
// any other upload. The id comes from the hash, so asking again answers the same upload.

// ErrNoStoreBlob is an upload the store does not hold (or no store at all).
var ErrNoStoreBlob = errors.New("the store does not hold this upload")

var shaPattern = regexp.MustCompile(`^[0-9a-f]{64}$`)

// storeUploadID is the upload of these bytes: the same hash, the same id.
func storeUploadID(sha string) string {
	raw, _ := hex.DecodeString(sha)
	return "up_" + base32.StdEncoding.WithPadding(base32.NoPadding).EncodeToString(raw[:10])
}

// UploadFromStore serves POST /uploads/from-store.
func (s *Server) UploadFromStore(w http.ResponseWriter, r *http.Request) {
	u := s.Uploads
	if r.Method != http.MethodPost {
		uploadError(w, http.StatusMethodNotAllowed, "bad-request", "Нужен POST", nil)
		return
	}
	var body struct {
		Sha256 string `json:"sha256"`
		Name   string `json:"name"`
		Type   string `json:"type"`
	}
	if json.NewDecoder(http.MaxBytesReader(w, r.Body, 64<<10)).Decode(&body) != nil || !shaPattern.MatchString(body.Sha256) {
		uploadError(w, http.StatusBadRequest, "bad-request", "Не удалось взять файл: запрос непонятен", nil)
		return
	}
	if u.FromStore == nil {
		uploadError(w, http.StatusNotFound, "no-store", "У машины нет хранилища хаба", nil)
		return
	}
	name, ok := cleanUploadName(body.Name)
	if !ok {
		uploadError(w, http.StatusBadRequest, "bad-name", "У файла недопустимое имя", nil)
		return
	}
	typ := "application/octet-stream"
	if mt, _, err := mime.ParseMediaType(body.Type); err == nil && body.Type != "" {
		typ = mt
	}
	kind := AttachmentFile
	if imageMimes[typ] {
		kind = AttachmentImage
	}
	ref := AttachmentRef{ID: storeUploadID(body.Sha256), Name: name, Kind: kind, Mime: typ}
	if !u.lock(ref.ID) {
		w.Header().Set("Retry-After", "1")
		uploadError(w, http.StatusTooManyRequests, "busy", "Этот файл уже берётся", nil)
		return
	}
	defer u.unlock(ref.ID)
	if raw, err := os.ReadFile(filepath.Join(u.Dir, ref.ID+".json")); err == nil {
		var have AttachmentRef
		if json.Unmarshal(raw, &have) == nil && have.ID == ref.ID {
			writeJSON(w, http.StatusOK, have)
			return
		}
	}
	if err := os.MkdirAll(u.Dir, 0o700); err != nil {
		uploadError(w, http.StatusInternalServerError, "internal", "На машине не удалось подготовить место для файла", nil)
		return
	}
	part := u.partFile(ref.ID)
	f, err := os.OpenFile(part, os.O_WRONLY|os.O_CREATE|os.O_TRUNC, 0o600)
	if err != nil {
		uploadError(w, http.StatusInternalServerError, "internal", "На машине не удалось создать файл", nil)
		return
	}
	limit := u.Limits.MaxFileBytes
	if kind == AttachmentImage {
		limit = u.Limits.MaxImageBytes
	}
	h := sha256.New()
	out := io.Writer(io.MultiWriter(f, h))
	var lim *capped
	if limit > 0 {
		lim = &capped{w: out, left: limit}
		out = lim
	}
	err = u.FromStore(r.Context(), body.Sha256, out)
	if err == nil {
		err = f.Sync()
	}
	_ = f.Close()
	fail := func(status int, code, message string) {
		_ = os.Remove(part)
		uploadError(w, status, code, message, nil)
	}
	switch {
	case lim != nil && lim.over:
		fail(http.StatusRequestEntityTooLarge, "too-large", "Файл больше допустимого размера")
		return
	case errors.Is(err, ErrNoStoreBlob):
		fail(http.StatusNotFound, "no-blob", "В хранилище хаба этого файла нет")
		return
	case err != nil:
		fail(http.StatusBadGateway, "store", "Хранилище хаба не отдало файл")
		return
	case hex.EncodeToString(h.Sum(nil)) != body.Sha256:
		fail(http.StatusBadGateway, "store", "Файл из хранилища хаба не совпал со своим хешем")
		return
	}
	meta, _ := json.Marshal(ref)
	if err := writeFileAtomic(filepath.Join(u.Dir, ref.ID+".json"), meta); err != nil {
		fail(http.StatusInternalServerError, "internal", "На машине не удалось сохранить файл")
		return
	}
	if err := os.Rename(part, filepath.Join(u.Dir, ref.ID+uploadExt(ref))); err != nil {
		_ = os.Remove(filepath.Join(u.Dir, ref.ID+".json"))
		fail(http.StatusInternalServerError, "internal", "На машине не удалось сохранить файл")
		return
	}
	writeJSON(w, http.StatusOK, ref)
}

// capped stops a copy past its limit.
type capped struct {
	w    io.Writer
	left int64
	over bool
}

func (c *capped) Write(p []byte) (int, error) {
	if int64(len(p)) > c.left {
		c.over = true
		return 0, errors.New("too large")
	}
	c.left -= int64(len(p))
	return c.w.Write(p)
}

// StoreFetcher reads an upload's bytes from a store by their sha256 (ErrNoStoreBlob when it does not hold them).
type StoreFetcher func(ctx context.Context, sha string, w io.Writer) error
