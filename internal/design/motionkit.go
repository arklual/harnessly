package design

import (
	"bytes"
	"compress/gzip"
	"crypto/sha256"
	"embed"
	"encoding/hex"
	"net/http"
	"path"
	"strconv"
	"strings"
	"sync"
)

// The motion kit of a video's board (HRN-576): GSAP and its plugins, served by the library itself, so a scene loads no
// third-party address and works offline. Only a board that asks for a file gets it; a board that does not costs nothing.
const motionKitPrefix = "/__lib/motion/"

//go:embed vendor/motion/*.js
var motionKitFS embed.FS

type motionKitFile struct {
	raw, gz []byte
	etag    string
}

var (
	motionKitOnce  sync.Once
	motionKitFiles map[string]*motionKitFile
)

func motionKit() map[string]*motionKitFile {
	motionKitOnce.Do(func() {
		motionKitFiles = map[string]*motionKitFile{}
		entries, err := motionKitFS.ReadDir("vendor/motion")
		if err != nil {
			panic("design: the motion kit is missing from the build: " + err.Error())
		}
		for _, e := range entries {
			raw, err := motionKitFS.ReadFile("vendor/motion/" + e.Name())
			if err != nil {
				panic("design: the motion kit is missing from the build: " + err.Error())
			}
			var buf bytes.Buffer
			zw, _ := gzip.NewWriterLevel(&buf, 9)
			_, _ = zw.Write(raw)
			_ = zw.Close()
			sum := sha256.Sum256(raw)
			motionKitFiles[e.Name()] = &motionKitFile{raw: raw, gz: buf.Bytes(), etag: `"` + hex.EncodeToString(sum[:16]) + `"`}
		}
	})
	return motionKitFiles
}

// serveMotionKit answers /__lib/motion/<file>; the address has no version, so the browser asks again after five minutes.
func (l *Library) serveMotionKit(w http.ResponseWriter, r *http.Request, pathname string, head bool) {
	f := motionKit()[path.Base(strings.TrimPrefix(pathname, motionKitPrefix))]
	if f == nil {
		sendHTML(w, 404, l.notFoundPage(), head)
		return
	}
	h := w.Header()
	h.Set("ETag", f.etag)
	h.Set("Cache-Control", "public, max-age=300")
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("Content-Type", "text/javascript; charset=utf-8")
	h.Add("Vary", "Accept-Encoding")
	if r.Header.Get("If-None-Match") == f.etag {
		w.WriteHeader(304)
		return
	}
	body := f.raw
	if takesGzip(r) {
		body = f.gz
		h.Set("Content-Encoding", "gzip")
	}
	h.Set("Content-Length", strconv.Itoa(len(body)))
	w.WriteHeader(200)
	if !head {
		_, _ = w.Write(body)
	}
}
