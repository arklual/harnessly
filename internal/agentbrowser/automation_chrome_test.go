package agentbrowser

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

// A sign-in page (Google's) refuses a browser that says it is automated. The debugging pipe alone makes Chrome say so
// (navigator.webdriver); the agent's browser must not.
func TestChromeLooksUnautomatedToSignIn(t *testing.T) {
	for _, mode := range []string{"headless", "xvfb"} {
		t.Run(mode, func(t *testing.T) {
			_, i := contractBrowser(t, mode)
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				w.Header().Set("Content-Type", "text/html")
				_, _ = fmt.Fprint(w, `<body>Sign in</body>`)
			}))
			defer server.Close()
			tab, err := i.AgentNewTab(t.Context(), "chat", server.URL)
			must(t, err)
			eventually(t, 5*time.Second, func() bool { return string(evaluate(t, i, tab.ID, "document.readyState")) == `"complete"` })
			if got := string(evaluate(t, i, tab.ID, "navigator.webdriver")); got != "false" {
				t.Fatalf("navigator.webdriver = %s", got)
			}
			must(t, i.CloseTab(t.Context(), tab.ID))
		})
	}
}
