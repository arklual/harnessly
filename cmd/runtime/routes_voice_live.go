package main

import (
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"

	"github.com/ly-solutions/harnessly/internal/agent"
	"github.com/ly-solutions/harnessly/internal/gate"
	"github.com/ly-solutions/harnessly/internal/limits"
	"github.com/ly-solutions/harnessly/internal/sameorigin"
	"github.com/ly-solutions/harnessly/internal/voice/realtime"
)

// The voice mode (internal/voice/realtime, HRN-1461): a spoken conversation in real time. The subscription route is
// unofficial and off until the person turns it on in Settings → ChatGPT; it is made with this machine's Codex sign-in.
// Like the ChatGPT integration, only the person's own page gets in, never an agent's cli-token.
//
//	GET    <platform>/voice/live                     state
//	PUT    <platform>/voice/live/settings            {subscription, voice}
//	POST   <platform>/voice/live/calls               {sdp, mode, voice, context} -> {id, sdp}
//	GET    <platform>/voice/live/calls/<id>/events   text/event-stream
//	POST   <platform>/voice/live/calls/<id>/say      {text, task?, speak?}
//	DELETE <platform>/voice/live/calls/<id>

var (
	voiceLiveMu  sync.Mutex
	voiceLiveFor = map[string]*realtime.Service{}
)

func voiceLiveService(d deps) *realtime.Service {
	voiceLiveMu.Lock()
	defer voiceLiveMu.Unlock()
	if s := voiceLiveFor[d.DataDir]; s != nil {
		return s
	}
	s := realtime.New(realtime.Config{
		Dir:       filepath.Join(d.DataDir, "voice-live"),
		Tokens:    codexTokens(d.Home),
		Endpoints: voiceLiveEndpoints(os.Getenv),
	})
	voiceLiveFor[d.DataDir] = s
	return s
}

// codexTokens reads the machine's Codex sign-in each time it is asked: Codex refreshes it itself, nothing rotates here.
func codexTokens(home string) realtime.TokenSource {
	return realtime.TokenFunc(func() (realtime.Token, bool) {
		l := limits.ReadCodexLogin(limits.CodexHome(os.Getenv("CODEX_HOME"), home))
		if l == nil {
			return realtime.Token{}, false
		}
		return realtime.Token{Access: l.AccessToken, Account: l.AccountID}, true
	})
}

// voiceLiveEndpoints are OpenAI's own, or a test's fake on this machine (RUNTIME_VOICE_CALL_URL and
// RUNTIME_VOICE_LIVE_URL, loopback only: a token never goes to another host).
func voiceLiveEndpoints(getenv func(string) string) realtime.Endpoints {
	call, live := strings.TrimSpace(getenv("RUNTIME_VOICE_CALL_URL")), strings.TrimSpace(getenv("RUNTIME_VOICE_LIVE_URL"))
	if call == "" && live == "" {
		return realtime.DefaultEndpoints()
	}
	if !chatgptEndpointOK(call) || !chatgptEndpointOK(strings.Replace(strings.Replace(live, "ws://", "http://", 1), "wss://", "https://", 1)) {
		agent.Log("warn", "voice: RUNTIME_VOICE_CALL_URL and RUNTIME_VOICE_LIVE_URL must both be loopback addresses; OpenAI's own are used")
		return realtime.DefaultEndpoints()
	}
	return realtime.Endpoints{Call: call, Live: live}
}

func voiceLiveRoutes(d deps) []gate.Route {
	guard := func(w http.ResponseWriter, r *http.Request) bool {
		if sameorigin.Refuse(w, r) {
			return false
		}
		if !d.SessionOK(r) {
			secretJSON(w, http.StatusUnauthorized, map[string]string{"error": "Unauthorized"})
			return false
		}
		return true
	}
	var routes []gate.Route
	for _, base := range []string{platformAPI + "/voice/live", "/agents" + platformAPI + "/voice/live"} {
		base := base
		var h http.Handler
		var once sync.Once
		routes = append(routes, gate.Route{
			Match: func(r *http.Request) bool { return r.URL.Path == base || strings.HasPrefix(r.URL.Path, base+"/") },
			Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				once.Do(func() { h = voiceLiveService(d).Handler(base, guard) })
				h.ServeHTTP(w, r)
			}),
		})
	}
	return routes
}
