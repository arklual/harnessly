package wire

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

// HRN-879: an upload put into the hub's store while the machine was off is taken from there when it is back, kept as
// any other upload, and asking again answers the same one.
func TestUploadFromTheStore(t *testing.T) {
	png := []byte("\x89PNG\r\n\x1a\n-a picture-")
	sum := sha256.Sum256(png)
	sha := hex.EncodeToString(sum[:])
	calls := 0
	dir := t.TempDir()
	s := &Server{Uploads: &Uploads{Dir: dir, Limits: DefaultLimits, FromStore: func(_ context.Context, want string, w io.Writer) error {
		calls++
		switch want {
		case sha:
			_, err := w.Write(png)
			return err
		case "b" + sha[1:]:
			_, err := w.Write([]byte("other bytes"))
			return err
		}
		return ErrNoStoreBlob
	}}}
	take := func(body map[string]any) *httptest.ResponseRecorder {
		raw, _ := json.Marshal(body)
		rec := httptest.NewRecorder()
		s.UploadFromStore(rec, httptest.NewRequest(http.MethodPost, "/api/v2/uploads/from-store", bytes.NewReader(raw)))
		return rec
	}
	rec := take(map[string]any{"sha256": sha, "name": "a.png", "type": "image/png"})
	var ref AttachmentRef
	if rec.Code != 200 || json.Unmarshal(rec.Body.Bytes(), &ref) != nil || !uploadIDPattern.MatchString(ref.ID) || ref.Kind != AttachmentImage {
		t.Fatalf("take: %d %s", rec.Code, rec.Body)
	}
	if got, err := os.ReadFile(filepath.Join(dir, ref.ID+".png")); err != nil || !bytes.Equal(got, png) {
		t.Fatalf("the file on the machine: %v", err)
	}
	if _, p, ok := s.Uploads.Get(ref.ID); !ok || p == "" {
		t.Errorf("not an upload the machine knows")
	}
	if again := take(map[string]any{"sha256": sha, "name": "a.png", "type": "image/png"}); again.Code != 200 || calls != 1 ||
		!bytes.Contains(again.Body.Bytes(), []byte(ref.ID)) {
		t.Errorf("again: %d %s, %d reads", again.Code, again.Body, calls)
	}
	if r := take(map[string]any{"sha256": "c" + sha[1:], "name": "b.png", "type": "image/png"}); r.Code != 404 {
		t.Errorf("not in the store: %d", r.Code)
	}
	if r := take(map[string]any{"sha256": "b" + sha[1:], "name": "b.png", "type": "image/png"}); r.Code != http.StatusBadGateway {
		t.Errorf("bytes that do not hash to the name: %d", r.Code)
	}
	if r := take(map[string]any{"sha256": "nope", "name": "b.png"}); r.Code != 400 {
		t.Errorf("a bad hash: %d", r.Code)
	}
	s.Uploads.FromStore = nil
	if r := take(map[string]any{"sha256": sha, "name": "a.png"}); r.Code != 404 {
		t.Errorf("without a store: %d", r.Code)
	}
}
