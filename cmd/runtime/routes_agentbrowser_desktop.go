package main

import (
	"net/http"

	"github.com/ly-solutions/harnessly/internal/gate"
)

// Keep the retired path out of the fallback proxy when the runtime runs in front of an older version.
func retiredAgentBrowserDesktopRoute() gate.Route {
	return gate.Route{
		Match: func(r *http.Request) bool { return pathIs(r, "/api/agent-browser/desktop") },
		Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			http.Error(w, "The desktop browser tunnel has been removed", http.StatusGone)
		}),
	}
}
