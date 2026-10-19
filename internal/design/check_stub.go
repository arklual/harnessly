package design

import "net/http"

// Placeholder until project creation lands.
func (a *API) Create(r *http.Request, resolveCwd func(string, []string) (string, error)) Answer {
	return Empty(501, nil)
}
