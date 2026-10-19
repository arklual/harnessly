package design

import (
	"net/http"

	"harnessly/internal/jsvalue"
)

// Placeholders until the check lands.
func (l *Library) AttachChecks(arts []*Artifact) {}

func (a *API) CLICheck(r *http.Request, body *jsvalue.Object, artifact string) Answer {
	return Empty(501, nil)
}

func (a *API) Create(r *http.Request, resolveCwd func(string, []string) (string, error)) Answer {
	return Empty(501, nil)
}
