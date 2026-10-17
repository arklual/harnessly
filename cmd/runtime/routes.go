package main

import (
	"net/http"

	"harnessly/internal/gate"
	"harnessly/internal/machine"
	"harnessly/internal/tmux"
)

// deps is what a group of routes may use.
type deps struct {
	Home          string
	DataDir       string
	WorkspaceRoot string
	Tmux          *tmux.Tmux
	Old           *gate.OldRuntime
	// SessionOK: the request carries a page session.
	SessionOK func(*http.Request) bool
	// APIRefusal is the old runtime API's answer to a caller with neither a page session nor the cli-token; refused is
	// false for anyone else.
	APIRefusal func(*http.Request) (status int, body any, h http.Header, refused bool)
}

// routeGroups are the JSON routes of the slices; each file adds its group in init.
var routeGroups []func(deps) []gate.JSONRoute

// bodyRouteGroups are the slices' read-only routes that answer more than JSON (files, pictures); added the same way.
var bodyRouteGroups []func(deps) []gate.BodyRoute

func init() { routeGroups = append(routeGroups, machineRoutes) }

// machineRoutes: read-only answers about this machine and a tab's working folder (slice fsread).
func machineRoutes(d deps) []gate.JSONRoute {
	return []gate.JSONRoute{
		{
			Slice: "fsread",
			Match: func(r *http.Request) bool { return pathIs(r, "/api/ticksly/peers") },
			Compute: func(r *http.Request) (int, any, http.Header) {
				if status, v, h, refused := d.APIRefusal(r); refused {
					return status, v, h
				}
				if !d.SessionOK(r) { // a cli-token alone is not a person
					return http.StatusForbidden, nil, nil
				}
				return 200, map[string]any{"peers": machine.Peers(d.Home)}, http.Header{"Cache-Control": {"no-store"}}
			},
		},
		{
			Slice: "fsread",
			Match: func(r *http.Request) bool { return pathIs(r, "/api/layout/cwd") },
			Compute: func(r *http.Request) (int, any, http.Header) {
				if status, v, h, refused := d.APIRefusal(r); refused {
					return status, v, h
				}
				if r.Method != http.MethodGet {
					return 405, map[string]string{"error": "Method not allowed"}, http.Header{"Allow": {"GET"}}
				}
				s := r.URL.Query().Get("session")
				if s == "" {
					return 400, map[string]string{"error": "session parameter required"}, nil
				}
				if !d.Tmux.HasSession(s) {
					return 404, map[string]string{"error": "Session not found"}, nil
				}
				cwd, last := machine.SessionCwd(d.Tmux, s)
				if cwd == "" {
					return 500, map[string]string{"error": "Failed to get CWD"}, nil
				}
				return 200, map[string]any{"cwd": cwd, "lastCommand": last}, nil
			},
		},
	}
}
