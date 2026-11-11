package filestore

import (
	"bytes"
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"
)

// uploadServer is the API with the caller named by X-Member (vm-1 when unset), all in the room uploads.
func uploadServer(t *testing.T, r *rig) (*httptest.Server, *Server) {
	t.Helper()
	api := NewServer(r.meta, r.blobs, func(req *http.Request, coll string) (Access, error) {
		if req.Header.Get("Authorization") != "Bearer "+machineTok {
			return Access{}, ErrUnauthorized
		}
		member := req.Header.Get("X-Member")
		if member == "" {
			member = "vm-1"
		}
		return Access{Member: member, Room: KindUploads}, nil
	})
	srv := httptest.NewServer(api.Handler())
	t.Cleanup(srv.Close)
	return srv, api
}

func callAs(t *testing.T, member, method, url string, body []byte) (int, []byte) {
	t.Helper()
	var rd io.Reader
	if body != nil {
		rd = bytes.NewReader(body)
	}
	req, _ := http.NewRequest(method, url, rd)
	req.Header.Set("Authorization", "Bearer "+machineTok)
	if member != "" {
		req.Header.Set("X-Member", member)
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	out, _ := io.ReadAll(resp.Body)
	return resp.StatusCode, out
}

func openUpload(t *testing.T, base string, data []byte) UploadState {
	t.Helper()
	body, _ := json.Marshal(UploadRequest{Sha: sum(data), Size: int64(len(data))})
	code, out := callAs(t, "", "POST", base+"/uploads", body)
	var st UploadState
	if code != 200 || json.Unmarshal(out, &st) != nil {
		t.Fatalf("open: %d %s", code, out)
	}
	return st
}

func partOf(data []byte, n int) []byte {
	end := min(int64(len(data)), int64(n+1)*PartSize)
	return data[int64(n)*PartSize : end]
}

func sendPart(t *testing.T, member, base, id string, n int, part []byte) (int, []byte) {
	t.Helper()
	return callAs(t, member, "PUT", fmt.Sprintf("%s/uploads/%s/parts/%d?sha=%s", base, id, n, sum(part)), part)
}

func TestAnUploadInPartsGoesOnAfterABreakAndBecomesABlob(t *testing.T) {
	eachCombo(t, func(t *testing.T, r *rig) {
		srv, _ := uploadServer(t, r)
		base := srv.URL + uploadsAPI
		data := make([]byte, 2*PartSize+12345)
		_, _ = rand.Read(data)

		code, out := callAs(t, "", "GET", base+"/uploads", nil)
		var lim UploadLimits
		if code != 200 || json.Unmarshal(out, &lim) != nil || lim.PartSize != PartSize || lim.MaxSize != DefaultMaxUpload {
			t.Fatalf("limits: %d %s", code, out)
		}
		st := openUpload(t, base, data)
		if !ValidUploadID(st.ID) || st.PartSize != PartSize || len(st.Parts) != 0 {
			t.Fatalf("opened %+v", st)
		}
		if c, out := sendPart(t, "", base, st.ID, 0, partOf(data, 0)); c != 204 {
			t.Fatalf("part 0: %d %s", c, out)
		}
		// Finishing with parts missing names them.
		if c, out := callAs(t, "", "POST", base+"/uploads/"+st.ID+"/complete", nil); c != 409 || !strings.Contains(string(out), "[1 2]") {
			t.Fatalf("complete with parts missing: %d %s", c, out)
		}
		// The connection broke: opening again gives the same upload and the part it has.
		again := openUpload(t, base, data)
		if again.ID != st.ID || len(again.Parts) != 1 || again.Parts[0].N != 0 || again.Parts[0].Sha != sum(partOf(data, 0)) {
			t.Fatalf("reopened %+v, want %s with part 0", again, st.ID)
		}
		for n := 1; n < 3; n++ {
			if c, out := sendPart(t, "", base, st.ID, n, partOf(data, n)); c != 204 {
				t.Fatalf("part %d: %d %s", n, c, out)
			}
		}
		if c, out := callAs(t, "", "POST", base+"/uploads/"+st.ID+"/complete", nil); c != 204 {
			t.Fatalf("complete: %d %s", c, out)
		}
		code, got := callAs(t, "", "GET", base+"/blobs/"+sum(data), nil)
		if code != 200 || !bytes.Equal(got, data) {
			t.Fatalf("the blob: %d, %d bytes", code, len(got))
		}
		// The upload is gone with its parts; the same contents again are done at once.
		if c, _ := sendPart(t, "", base, st.ID, 0, partOf(data, 0)); c != 404 {
			t.Fatalf("a part of a finished upload: %d", c)
		}
		if _, err := r.blobs.OpenPart(bg, KindUploads, st.ID, 0); !errors.Is(err, os.ErrNotExist) {
			t.Fatalf("a part stayed: %v", err)
		}
		if st := openUpload(t, base, data); !st.Done {
			t.Fatalf("contents the room holds: %+v", st)
		}
	})
}

func TestAnUploadRefusesWhatItWasNotAnnounced(t *testing.T) {
	eachCombo(t, func(t *testing.T, r *rig) {
		srv, api := uploadServer(t, r)
		base := srv.URL + uploadsAPI
		data := make([]byte, PartSize+10)
		_, _ = rand.Read(data)

		api.SetMaxUpload(PartSize)
		body, _ := json.Marshal(UploadRequest{Sha: sum(data), Size: int64(len(data))})
		if c, _ := callAs(t, "", "POST", base+"/uploads", body); c != http.StatusRequestEntityTooLarge {
			t.Fatalf("above the limit: %d", c)
		}
		api.SetMaxUpload(0)
		st := openUpload(t, base, data)

		// A part that does not hash to its sha, one of the wrong size, one past the end.
		bad := append([]byte(nil), partOf(data, 1)...)
		if c, _ := callAs(t, "", "PUT", fmt.Sprintf("%s/uploads/%s/parts/1?sha=%s", base, st.ID, sum(data[:10])), bad); c != 400 {
			t.Fatalf("a part with another hash: %d", c)
		}
		if c, _ := sendPart(t, "", base, st.ID, 1, data[:11]); c != 400 {
			t.Fatalf("a last part of the wrong size: %d", c)
		}
		if c, _ := sendPart(t, "", base, st.ID, 2, data[:10]); c != 400 {
			t.Fatalf("a part past the end: %d", c)
		}
		// Another member of the room neither adds to it nor finishes it.
		if c, _ := sendPart(t, "vm-2", base, st.ID, 1, partOf(data, 1)); c != 404 {
			t.Fatalf("another member's part: %d", c)
		}
		if c, _ := callAs(t, "vm-2", "POST", base+"/uploads/"+st.ID+"/complete", nil); c != 404 {
			t.Fatalf("another member's complete: %d", c)
		}
		// Parts that do not make the announced contents drop the upload.
		other := make([]byte, len(data))
		_, _ = rand.Read(other)
		for n := 0; n < 2; n++ {
			if c, out := sendPart(t, "", base, st.ID, n, partOf(other, n)); c != 204 {
				t.Fatalf("part %d: %d %s", n, c, out)
			}
		}
		if c, _ := callAs(t, "", "POST", base+"/uploads/"+st.ID+"/complete", nil); c != 400 {
			t.Fatalf("parts of other contents: %d", c)
		}
		if c, _ := callAs(t, "", "HEAD", base+"/blobs/"+sum(data), nil); c != 404 {
			t.Fatalf("the announced contents were kept: %d", c)
		}
		if again := openUpload(t, base, data); again.ID == st.ID || len(again.Parts) != 0 {
			t.Fatalf("the bad upload stayed: %+v", again)
		}
	})
}

func TestAnUploadNobodyFinishesIsRemovedAfterItsTerm(t *testing.T) {
	eachCombo(t, func(t *testing.T, r *rig) {
		srv, api := uploadServer(t, r)
		base := srv.URL + uploadsAPI
		now := time.Now()
		api.now = func() time.Time { return now }
		data := make([]byte, PartSize+10)
		_, _ = rand.Read(data)
		st := openUpload(t, base, data)
		if c, _ := sendPart(t, "", base, st.ID, 0, partOf(data, 0)); c != 204 {
			t.Fatalf("part: %d", c)
		}
		if n := api.SweepUploads(bg); n != 0 {
			t.Fatalf("swept %d uploads in their term", n)
		}
		now = now.Add(UploadTTL + 2*time.Hour)
		if n := api.SweepUploads(bg); n != 1 {
			t.Fatalf("swept %d expired uploads, want 1", n)
		}
		if _, err := r.blobs.OpenPart(bg, KindUploads, st.ID, 0); !errors.Is(err, os.ErrNotExist) {
			t.Fatalf("the part of an expired upload stayed: %v", err)
		}
		if c, _ := sendPart(t, "", base, st.ID, 1, partOf(data, 1)); c != 404 {
			t.Fatalf("a part of an expired upload: %d", c)
		}
	})
}

func TestPutUpToKeepsItsOwnLimit(t *testing.T) {
	eachCombo(t, func(t *testing.T, r *rig) {
		data := []byte("eleven byte")
		if err := r.blobs.PutUpTo(bg, KindUploads, sum(data), bytes.NewReader(data), 10); !errors.Is(err, ErrBadRequest) {
			t.Fatalf("over the limit: %v", err)
		}
		if err := r.blobs.PutUpTo(bg, KindUploads, sum(data), bytes.NewReader(data), 11); err != nil {
			t.Fatal(err)
		}
	})
}
