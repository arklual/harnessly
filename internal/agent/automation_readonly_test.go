package agent

import (
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"sync"
	"testing"

	"github.com/ly-solutions/harnessly/internal/hubproto"
)

// The read-only start (HRN-1915) reaches the runtime as a start able only to read, whatever mode its request names.
func TestHubReadOnlyStartForcesTheMode(t *testing.T) {
	var mu sync.Mutex
	var modes []string
	r := startHubAgent(t, rigOptions{runtimeRoute: func(w http.ResponseWriter, req *http.Request) bool {
		if !strings.HasSuffix(req.URL.Path, "/api/agent/automations/start") {
			return false
		}
		raw, _ := io.ReadAll(req.Body)
		var b struct {
			SafetyMode string `json:"safetyMode"`
		}
		_ = json.Unmarshal(raw, &b)
		mu.Lock()
		modes = append(modes, b.SafetyMode)
		mu.Unlock()
		w.Header().Set("content-type", "application/json")
		_, _ = w.Write([]byte(`{"ok":true}`))
		return true
	}})
	c := r.connect()
	c.mustCall(hubproto.OpConversationsStartReadOnly, map[string]any{"prompt": "p", "runId": "dr_1", "resultToken": "tok-1", "safetyMode": "full"})
	c.mustCall("conversations.start", map[string]any{"prompt": "p", "runId": "dr_2", "resultToken": "tok-2"})
	mu.Lock()
	defer mu.Unlock()
	if len(modes) != 2 || modes[0] != hubproto.SafetyReadOnlyDraft || modes[1] != "" {
		t.Fatalf("modes the runtime got: %q", modes)
	}
}
