package subagents

import (
	"net/http"
	"path/filepath"
	"strings"

	"harnessly/internal/gate"
	"harnessly/internal/jscompat"
	"harnessly/internal/nodejson"
)

// Paths are where the agents keep their transcripts: only a jsonl under one of them may be read.
type Paths struct {
	ClaudeProjects, CodexSessions string
}

func resolve(p string) string {
	abs, err := filepath.Abs(p)
	if err != nil {
		return filepath.Clean(p)
	}
	return abs
}

// Codex says whether a path is a Codex transcript.
func (p Paths) Codex(file string) bool {
	r := resolve(file)
	return strings.HasPrefix(r, p.CodexSessions+string(filepath.Separator)) && strings.HasSuffix(r, ".jsonl")
}

// Allowed says whether a path is a transcript of either agent.
func (p Paths) Allowed(file string) bool {
	r := resolve(file)
	if !strings.HasSuffix(r, ".jsonl") {
		return false
	}
	sep := string(filepath.Separator)
	return strings.HasPrefix(r, p.ClaudeProjects+sep) || strings.HasPrefix(r, p.CodexSessions+sep)
}

// Route answers GET <platform API>/subagents?jsonlPath=<transcript>: the subagents of a Claude conversation; a Codex
// one has none ({subagents: [], supported: false}).
type Route struct {
	Lister *Lister
	Paths  Paths
	// Authorized is the old API's own check (a page session or the cli-token), SessionOK the page session the handler
	// asks for besides.
	Authorized, SessionOK func(*http.Request) bool
}

// Answer is the whole answer, refusals included.
func (rt *Route) Answer(r *http.Request) (int, any, http.Header) {
	if !rt.Authorized(r) {
		return http.StatusUnauthorized, gate.Raw{ContentType: "application/json", Body: []byte(`{"error":"Unauthorized"}`)}, nil
	}
	if !rt.SessionOK(r) {
		return nodejson.Answer(r, http.StatusForbidden, map[string]string{"error": "Forbidden"}, nil)
	}
	if r.Method != http.MethodGet {
		return http.StatusMethodNotAllowed, nil, http.Header{"Allow": {"GET"}}
	}
	path := ""
	if v := jscompat.Query(r.URL.RawQuery)["jsonlPath"]; len(v) == 1 {
		path = v[0]
	}
	if path == "" || !rt.Paths.Allowed(path) {
		return nodejson.Answer(r, http.StatusBadRequest, map[string]string{"error": "Invalid session"}, nil)
	}
	type answer struct {
		Subagents []Summary `json:"subagents"`
		Supported bool      `json:"supported"`
	}
	if rt.Paths.Codex(path) {
		return nodejson.Answer(r, http.StatusOK, answer{[]Summary{}, false}, nil)
	}
	return nodejson.Answer(r, http.StatusOK, answer{rt.Lister.List(path), true}, http.Header{"Cache-Control": {"no-store"}})
}
