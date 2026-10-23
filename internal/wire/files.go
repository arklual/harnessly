package wire

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"unicode/utf8"

	"github.com/ly-solutions/harnessly/internal/agent"
)

// Files: the folder of a conversation as the person browses it beside the chat. Paths are relative to the conversation's
// folder; the machine refuses what leaves it.

// FileKind is what a listed entry is. Links and special files are not listed.
type FileKind string

const (
	FileFile      FileKind = "file"
	FileDirectory FileKind = "directory"
)

// FileKinds is every FileKind, in the schema's order.
var FileKinds = []FileKind{FileFile, FileDirectory}

// FilesPathMax is the longest path a page may ask for, in bytes.
const FilesPathMax = 4096

// FileEntry is one entry of a folder: its name, its path from the conversation's folder.
type FileEntry struct {
	Name string   `json:"name"`
	Path string   `json:"path"`
	Kind FileKind `json:"kind"`
}

func (e FileEntry) Validate() error {
	return errors.Join(need("name", e.Name), need("path", e.Path), in("kind", e.Kind, FileKinds))
}

// DirListing is the answer of GET /api/v2/conversations/{id}/files?path=<folder>: folders first, then files, by name.
// Truncated: the folder holds more than the machine looks at (2000 entries).
type DirListing struct {
	Path      string      `json:"path"`
	Entries   []FileEntry `json:"entries"`
	Truncated bool        `json:"truncated"`
}

func (d DirListing) Validate() error { return each("entries", d.Entries) }

// FileContent is the answer of GET /api/v2/conversations/{id}/file?path=<file>: a UTF-8 text file of at most 1 MB.
type FileContent struct {
	Path    string `json:"path"`
	Content string `json:"content"`
	Bytes   int    `json:"bytes"`
}

func (f FileContent) Validate() error {
	if f.Bytes < 0 {
		return errors.New("bytes: negative")
	}
	return need("path", f.Path)
}

// FileRefusal is the answer of a files page that refuses: the code of the protocol and a message worded for the person.
type FileRefusal struct {
	R       ResultKind `json:"r"`
	Code    RefuseCode `json:"code"`
	Message string     `json:"message"`
}

func (f FileRefusal) Validate() error {
	return errors.Join(in("r", f.R, []ResultKind{ResultRefused}), in("code", f.Code, RefuseCodes), need("message", f.Message))
}

// FileError is what a FilesSource refuses with: forbidden (outside the folder, no access), not-found (gone, or not a
// folder), unsupported (not text, not UTF-8, over 1 MB), internal.
type FileError struct {
	Code    RefuseCode
	Message string
}

func (e *FileError) Error() string { return e.Message }

// FilesSource reads the folder of a conversation. Errors: convo.ErrNotFound (no such conversation), a *FileError.
type FilesSource interface {
	Dir(ctx context.Context, conv, path string) (DirListing, error)
	File(ctx context.Context, conv, path string) (FileContent, error)
}

// files serves GET /api/v2/conversations/{id}/files (a folder) and .../file (a text file); the folder is ?path=, empty
// for the conversation's own.
func (s *Server) files(ctx context.Context, w http.ResponseWriter, r *http.Request, conv string, one bool) {
	if s.Files == nil {
		refuse(w, RefuseNotFound)
		return
	}
	path := r.URL.Query().Get("path")
	if len(path) > FilesPathMax || !utf8.ValidString(path) || strings.ContainsRune(path, 0) || one && path == "" {
		writeJSON(w, http.StatusBadRequest, FileRefusal{R: ResultRefused, Code: RefuseBadRequest, Message: "path"})
		return
	}
	var out interface{ Validate() error }
	var err error
	if one {
		out, err = s.Files.File(ctx, conv, path)
	} else {
		var list DirListing
		list, err = s.Files.Dir(ctx, conv, path)
		if list.Entries == nil {
			list.Entries = []FileEntry{}
		}
		out = list
	}
	var fe *FileError
	switch {
	case err == nil:
		s.writeChecked(w, r, out)
	case errors.As(err, &fe):
		status := refusalStatus[fe.Code]
		if fe.Code == RefuseUnsupported {
			status = http.StatusUnsupportedMediaType
		}
		if status == 0 {
			status = http.StatusInternalServerError
		}
		writeJSON(w, status, FileRefusal{R: ResultRefused, Code: fe.Code, Message: fe.Message})
	case s.NotFound != nil && s.NotFound(err):
		refuse(w, RefuseNotFound)
	case ctx.Err() != nil:
		refuse(w, RefuseTimeout)
	default:
		agent.Log("warn", "v2: files failed", agent.F{K: "path", V: r.URL.Path}, agent.F{K: "error", V: err.Error()})
		refuse(w, RefuseInternal)
	}
}
