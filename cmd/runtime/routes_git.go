package main

import (
	"net/http"
	"net/url"

	"harnessly/internal/gate"
	"harnessly/internal/gitread"
	"harnessly/internal/nodejson"
)

func init() { routeGroups = append(routeGroups, gitRoutes) }

// cleanQuery is the request's query when it parses without error and names each of keys at most once: the old runtime
// read a repeated or malformed parameter its own way, so such a request stays with it.
func cleanQuery(r *http.Request, keys ...string) (url.Values, bool) {
	q, err := url.ParseQuery(r.URL.RawQuery)
	if err != nil {
		return nil, false
	}
	for _, k := range keys {
		if len(q[k]) > 1 {
			return nil, false
		}
	}
	return q, true
}

// gitRoutes: the read-only git answers about a tab's working folder and a repository (slice fsread). Each answer
// carries the ETag the old runtime's dispatcher gave it.
func gitRoutes(d deps) []gate.JSONRoute {
	svc := gitread.New(d.Tmux)
	route := func(path string, keys []string, extra func(url.Values) bool, answer func(url.Values) (int, any)) gate.JSONRoute {
		return gate.JSONRoute{
			Slice: "fsread",
			Match: func(r *http.Request) bool {
				if r.Method != http.MethodGet || !pathIs(r, path) {
					return false
				}
				q, ok := cleanQuery(r, keys...)
				return ok && (extra == nil || extra(q))
			},
			Compute: func(r *http.Request) (int, any, http.Header) {
				if status, v, h, refused := d.APIRefusal(r); refused {
					return status, v, h
				}
				q, _ := cleanQuery(r)
				status, v := answer(q)
				return nodejson.Answer(r, status, v, nil)
			},
		}
	}
	tabKeys := []string{"tmuxSession", "force"}
	return []gate.JSONRoute{
		route("/api/git/branch", tabKeys, nil, svc.Branch),
		route("/api/git/status", tabKeys, nil, svc.Status),
		// fetch=true fetches from the remote first: a write, left to the old runtime.
		route("/api/layout/diff", []string{"session", "hashOnly", "fetch"}, func(q url.Values) bool { return q.Get("fetch") != "true" }, svc.Diff),
		route("/api/layout/commit-diff", []string{"session", "hash"}, nil, svc.CommitDiff),
		route("/api/layout/git-log", []string{"session", "limit", "skip"}, nil, svc.GitLog),
		{
			Slice: "fsread",
			Match: func(r *http.Request) bool {
				if r.Method != http.MethodGet || !pathIs(r, platformAPI+"/changes") {
					return false
				}
				_, ok := cleanQuery(r)
				return ok
			},
			Compute: func(r *http.Request) (int, any, http.Header) {
				if status, v, h, refused := d.APIRefusal(r); refused {
					return status, v, h
				}
				if !d.SessionOK(r) { // a cli-token alone is not a person
					return nodejson.Answer(r, http.StatusForbidden, map[string]string{"error": "Forbidden"}, nil)
				}
				q, _ := cleanQuery(r)
				status, v := gitread.CommitChanges(q)
				return nodejson.Answer(r, status, v, http.Header{"Cache-Control": {"no-store"}})
			},
		},
	}
}
