package filesync

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"time"

	"github.com/ly-solutions/harnessly/internal/filestore"
)

// UploadLimits asks what the store takes in parts; zero limits from a store without uploads in parts (an older one).
func (c *Client) UploadLimits(ctx context.Context) (filestore.UploadLimits, error) {
	resp, err := c.do(ctx, http.MethodGet, "/uploads", nil)
	if err != nil {
		return filestore.UploadLimits{}, err
	}
	defer resp.Body.Close()
	switch resp.StatusCode {
	case http.StatusOK:
	case http.StatusNotFound, http.StatusMethodNotAllowed:
		return filestore.UploadLimits{}, nil
	default:
		return filestore.UploadLimits{}, failure(resp)
	}
	var out filestore.UploadLimits
	err = json.NewDecoder(io.LimitReader(resp.Body, 1<<12)).Decode(&out)
	return out, err
}

// partTries is how many times one part is sent before the upload gives up (it goes on from there the next time).
var partTries = []time.Duration{0, time.Second, 5 * time.Second}

// PutLarge uploads size bytes of r, which hash to sha, in parts. The store keeps the parts it got: a call after a
// broken one sends only the missing ones. ErrTooBig when the store does not take contents this big (or takes no
// uploads in parts).
func (c *Client) PutLarge(ctx context.Context, sha string, size int64, r io.ReaderAt) error {
	for attempt := 0; ; attempt++ {
		err := c.putLarge(ctx, sha, size, r)
		// An upload that expired (or was dropped for a bad part) in the middle starts once more.
		if errors.Is(err, errUploadGone) && attempt == 0 {
			continue
		}
		return err
	}
}

var errUploadGone = errors.New("the store has no such upload any more")

func (c *Client) putLarge(ctx context.Context, sha string, size int64, r io.ReaderAt) error {
	st, err := c.openUpload(ctx, sha, size)
	if err != nil || st.Done {
		return err
	}
	if st.PartSize <= 0 || st.PartSize > filestore.PartSize {
		return fmt.Errorf("store: an upload with parts of %d bytes", st.PartSize)
	}
	have := map[int]bool{}
	for _, p := range st.Parts {
		have[p.N] = true
	}
	count := int((size + st.PartSize - 1) / st.PartSize)
	buf := make([]byte, st.PartSize)
	for n := 0; n < count; n++ {
		if have[n] {
			continue
		}
		off := int64(n) * st.PartSize
		part := buf[:min(st.PartSize, size-off)]
		if _, err := r.ReadAt(part, off); err != nil && !(errors.Is(err, io.EOF) && n == count-1) {
			return err
		}
		sum := sha256.Sum256(part)
		if err := c.sendPart(ctx, st.ID, n, hex.EncodeToString(sum[:]), part); err != nil {
			return err
		}
	}
	return c.completeUpload(ctx, st.ID)
}

func (c *Client) openUpload(ctx context.Context, sha string, size int64) (filestore.UploadState, error) {
	body, _ := json.Marshal(filestore.UploadRequest{Sha: sha, Size: size})
	resp, err := c.do(ctx, http.MethodPost, "/uploads", body)
	if err != nil {
		return filestore.UploadState{}, err
	}
	defer resp.Body.Close()
	switch resp.StatusCode {
	case http.StatusOK:
	case http.StatusNotFound, http.StatusMethodNotAllowed:
		return filestore.UploadState{}, fmt.Errorf("%w: the store takes no uploads in parts", ErrTooBig)
	case http.StatusRequestEntityTooLarge:
		return filestore.UploadState{}, fmt.Errorf("%w: %v", ErrTooBig, failure(resp))
	default:
		return filestore.UploadState{}, failure(resp)
	}
	var st filestore.UploadState
	err = json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&st)
	return st, err
}

func (c *Client) sendPart(ctx context.Context, id string, n int, sha string, data []byte) error {
	var err error
	for _, wait := range partTries {
		if wait > 0 {
			select {
			case <-ctx.Done():
				return ctx.Err()
			case <-time.After(wait):
			}
		}
		var resp *http.Response
		resp, err = c.do(ctx, http.MethodPut, "/uploads/"+id+"/parts/"+strconv.Itoa(n)+"?sha="+sha, data)
		if err != nil {
			if errors.Is(err, ErrUnauthorized) || ctx.Err() != nil {
				return err
			}
			continue
		}
		code := resp.StatusCode
		if code == http.StatusNoContent {
			resp.Body.Close()
			return nil
		}
		err = failure(resp)
		resp.Body.Close()
		switch {
		case code == http.StatusNotFound:
			return fmt.Errorf("%w: %v", errUploadGone, err)
		case code < 500:
			return err
		}
	}
	return err
}

func (c *Client) completeUpload(ctx context.Context, id string) error {
	resp, err := c.do(ctx, http.MethodPost, "/uploads/"+id+"/complete", []byte{})
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	switch resp.StatusCode {
	case http.StatusNoContent:
		return nil
	case http.StatusNotFound:
		return fmt.Errorf("%w: %v", errUploadGone, failure(resp))
	}
	return failure(resp)
}
