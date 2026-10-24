package wire

import (
	"context"
	"errors"
	"net/http"
	"unicode/utf8"

	"github.com/ly-solutions/harnessly/internal/agent"
)

// OpenTab is the tab of the right pane a link or a name of the chat opens in: a tracker task, a GitLab merge request or
// commit, a published document or board, or any other site in the browser.
type OpenTab string

const (
	OpenTask      OpenTab = "task"
	OpenGitLab    OpenTab = "gitlab"
	OpenArtifacts OpenTab = "artifacts"
	OpenBrowser   OpenTab = "browser"
)

// OpenTabs is every OpenTab, in the schema's order.
var OpenTabs = []OpenTab{OpenTask, OpenGitLab, OpenArtifacts, OpenBrowser}

// OpenRefMax is the longest ref the page may ask about, in bytes.
const OpenRefMax = 512

// ErrNothingToOpen: the ref is neither a task, a merge request, a document nor a site; the page opens nothing.
var ErrNothingToOpen = errors.New("nothing to open")

// OpenTarget is the answer of GET /api/v2/conversations/{id}/open?ref=<ref>: the tab and what it shows.
type OpenTarget struct {
	Tab    OpenTab `json:"tab"`
	Target string  `json:"target"`
}

func (o OpenTarget) Validate() error {
	return errors.Join(in("tab", o.Tab, OpenTabs), need("target", o.Target))
}

// open serves GET /api/v2/conversations/{id}/open: where a chip or a link of the conversation opens. It reads and
// changes nothing, so it needs no guard against other origins.
func (s *Server) open(ctx context.Context, w http.ResponseWriter, r *http.Request, conv string) {
	if s.Open == nil {
		refuse(w, RefuseNotFound)
		return
	}
	ref := r.URL.Query().Get("ref")
	if ref == "" || len(ref) > OpenRefMax || !utf8.ValidString(ref) {
		refuse(w, RefuseBadRequest)
		return
	}
	target, err := s.Open(ctx, conv, ref)
	switch {
	case errors.Is(err, ErrNothingToOpen), err != nil && s.NotFound != nil && s.NotFound(err):
		refuse(w, RefuseNotFound)
	case err != nil:
		agent.Log("warn", "v2: open failed", agent.F{K: "path", V: r.URL.Path}, agent.F{K: "error", V: err.Error()})
		refuse(w, RefuseInternal)
	default:
		s.writeChecked(w, r, target)
	}
}
