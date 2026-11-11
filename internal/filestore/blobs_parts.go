package filestore

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"os"
	"path"
	"path/filepath"
	"strconv"

	"github.com/minio/minio-go/v7"
)

// The parts of an upload under way live apart from the room's blobs: a folder's parts/<room>/<upload>/<n>, a bucket's
// <prefix>/rooms/<room>/parts/<upload>/<n>. A listing of the blobs (and so the gc) never sees them; they leave with
// their upload (put together, cancelled or expired).

// readPart reads exactly size bytes of r and checks they hash to sha.
func readPart(r io.Reader, sha string, size int64) ([]byte, error) {
	if !ValidSha(sha) || size < 0 || size > PartSize {
		return nil, fmt.Errorf("%w: part sha or size", ErrBadRequest)
	}
	buf := make([]byte, size+1)
	n, err := io.ReadFull(r, buf)
	if err != nil && err != io.ErrUnexpectedEOF && err != io.EOF {
		return nil, err
	}
	if int64(n) != size {
		return nil, fmt.Errorf("%w: the part is %d bytes, %d expected", ErrBadRequest, n, size)
	}
	sum := sha256.Sum256(buf[:n])
	if hex.EncodeToString(sum[:]) != sha {
		return nil, fmt.Errorf("%w: the part does not hash to %s", ErrBadRequest, sha)
	}
	return buf[:n], nil
}

func (f *fileBlobs) partsDir(room, upload string) string {
	return filepath.Join(f.root, "parts", room, upload)
}

func (f *fileBlobs) PutPart(_ context.Context, room, upload string, n int, sha string, size int64, r io.Reader) error {
	if !ValidUploadID(upload) || n < 0 {
		return fmt.Errorf("%w: upload", ErrBadRequest)
	}
	data, err := readPart(r, sha, size)
	if err != nil {
		return err
	}
	dir := f.partsDir(room, upload)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	tmp, err := os.CreateTemp(dir, ".part-*")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	_, err = tmp.Write(data)
	if err == nil {
		err = tmp.Sync()
	}
	if cerr := tmp.Close(); err == nil {
		err = cerr
	}
	if err != nil {
		return err
	}
	return os.Rename(tmp.Name(), filepath.Join(dir, strconv.Itoa(n)))
}

func (f *fileBlobs) OpenPart(_ context.Context, room, upload string, n int) (io.ReadCloser, error) {
	if !ValidUploadID(upload) || n < 0 {
		return nil, os.ErrNotExist
	}
	return os.Open(filepath.Join(f.partsDir(room, upload), strconv.Itoa(n)))
}

func (f *fileBlobs) DeleteParts(_ context.Context, room, upload string) error {
	if !ValidUploadID(upload) {
		return nil
	}
	return os.RemoveAll(f.partsDir(room, upload))
}

func (s *s3Blobs) partsDir(room, upload string) string {
	return path.Join(s.prefix, "rooms", room, "parts", upload) + "/"
}

func (s *s3Blobs) PutPart(ctx context.Context, room, upload string, n int, sha string, size int64, r io.Reader) error {
	if !ValidUploadID(upload) || n < 0 {
		return fmt.Errorf("%w: upload", ErrBadRequest)
	}
	data, err := readPart(r, sha, size)
	if err != nil {
		return err
	}
	_, err = s.c.PutObject(ctx, s.bucket, s.partsDir(room, upload)+strconv.Itoa(n), bytes.NewReader(data), size,
		minio.PutObjectOptions{ContentType: "application/octet-stream"})
	return err
}

func (s *s3Blobs) OpenPart(ctx context.Context, room, upload string, n int) (io.ReadCloser, error) {
	if !ValidUploadID(upload) || n < 0 {
		return nil, os.ErrNotExist
	}
	o, err := s.c.GetObject(ctx, s.bucket, s.partsDir(room, upload)+strconv.Itoa(n), minio.GetObjectOptions{})
	if err != nil {
		return nil, err
	}
	if _, err := o.Stat(); err != nil {
		o.Close()
		if notFound(err) {
			return nil, os.ErrNotExist
		}
		return nil, err
	}
	return o, nil
}

func (s *s3Blobs) DeleteParts(ctx context.Context, room, upload string) error {
	if !ValidUploadID(upload) {
		return nil
	}
	ctx, stop := context.WithCancel(ctx)
	defer stop()
	var errs []error
	for o := range s.c.ListObjects(ctx, s.bucket, minio.ListObjectsOptions{Prefix: s.partsDir(room, upload), Recursive: true}) {
		if o.Err != nil {
			return o.Err
		}
		if err := s.c.RemoveObject(ctx, s.bucket, o.Key, minio.RemoveObjectOptions{}); err != nil && !notFound(err) {
			errs = append(errs, err)
		}
	}
	return errors.Join(errs...)
}
