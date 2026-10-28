package wire

import (
	"context"
	"errors"
	"net/http"

	"github.com/ly-solutions/harnessly/internal/jsonlog"
)

// MadeKind is what a chat made, opened or changed that the «made in this chat» block lists.
type MadeKind string

const (
	MadeDoc    MadeKind = "doc"
	MadeBoard  MadeKind = "board"
	MadeDesign MadeKind = "design"
)

// MadeKinds is every MadeKind, in the schema's order.
var MadeKinds = []MadeKind{MadeDoc, MadeBoard, MadeDesign}

// MadeMax is the most items one answer holds.
const MadeMax = 60

// MadeItem is one thing the chat made or touched. Ref is the page's URL for a doc or a board (a board keeps its ?k=
// key, it is what opens it; never show it), the design's id for a design. Title is "" when the runtime does not know
// it. Op is "created" or "changed" (opening counts as changed). Cover and DesignKind are set for a design only.
type MadeItem struct {
	Kind       MadeKind    `json:"kind"`
	Ref        string      `json:"ref"`
	Title      string      `json:"title"`
	Op         OutputOp    `json:"op"`
	At         Ms          `json:"at"`
	Cover      *string     `json:"cover"`
	DesignKind *DesignKind `json:"designKind"`
}

func (m MadeItem) Validate() error {
	errs := []error{in("kind", m.Kind, MadeKinds), need("ref", m.Ref), in("op", m.Op, OutputOps), nonNegative("at", m.At)}
	if m.Kind == MadeDesign {
		if m.DesignKind == nil {
			errs = append(errs, errors.New("designKind: null for a design"))
		} else {
			errs = append(errs, in("designKind", *m.DesignKind, DesignKinds))
		}
	} else if m.Cover != nil || m.DesignKind != nil {
		errs = append(errs, errors.New("cover and designKind are for a design"))
	}
	return errors.Join(errs...)
}

// ChatMade is GET /api/v2/conversations/{id}/made: what the chat made, opened or changed, newest first, at most
// MadeMax. Complete is false while the runtime is still reading a long transcript behind the answer; ask again.
type ChatMade struct {
	Items    []MadeItem `json:"items"`
	Complete bool       `json:"complete"`
}

func (c ChatMade) Validate() error {
	errs := []error{each("items", c.Items)}
	if len(c.Items) > MadeMax {
		errs = append(errs, errors.New("items: over MadeMax"))
	}
	return errors.Join(errs...)
}

// made serves GET /api/v2/conversations/{id}/made. It reads and changes nothing.
func (s *Server) made(ctx context.Context, w http.ResponseWriter, r *http.Request, conv string) {
	if s.Made == nil {
		refuse(w, RefuseNotFound)
		return
	}
	out, err := s.Made(ctx, conv)
	switch {
	case err != nil && s.NotFound != nil && s.NotFound(err):
		refuse(w, RefuseNotFound)
	case err != nil:
		jsonlog.Log("warn", "v2: made failed", jsonlog.F{K: "path", V: r.URL.Path}, jsonlog.F{K: "error", V: err.Error()})
		refuse(w, RefuseInternal)
	default:
		if out.Items == nil {
			out.Items = []MadeItem{}
		}
		s.writeChecked(w, r, out)
	}
}
