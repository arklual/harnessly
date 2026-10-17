package gate

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"reflect"
	"sync"
	"time"

	"harnessly/internal/agent"
)

// JSONRoute is a read-only route a slice answers with JSON. Before the slice is switched on it can run in the shadow:
// the old runtime answers the page, the Go answer is computed next to it and the two are compared, so a slice is
// switched on only after its answers have matched on live traffic.
type JSONRoute struct {
	Slice string
	Match func(*http.Request) bool
	// Compute is the whole answer, a refusal to an unauthorized caller included: status, value (encoded as JSON; nil
	// for an empty body) and extra headers.
	Compute func(*http.Request) (int, any, http.Header)
}

// shadowStats counts the comparisons of each slice for the periodic log.
type shadowStats struct {
	mu      sync.Mutex
	matched map[string]int
	differ  map[string]int
}

func (s *shadowStats) note(slice string, same bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if same {
		s.matched[slice]++
	} else {
		s.differ[slice]++
	}
}

func (s *shadowStats) take() (map[string]int, map[string]int) {
	s.mu.Lock()
	defer s.mu.Unlock()
	m, d := s.matched, s.differ
	s.matched, s.differ = map[string]int{}, map[string]int{}
	return m, d
}

func writeJSON(w http.ResponseWriter, status int, v any, h http.Header) {
	for k, vs := range h {
		for _, x := range vs {
			w.Header().Add(k, x)
		}
	}
	if v == nil {
		w.WriteHeader(status)
		return
	}
	raw := encodeJSON(v)
	if w.Header().Get("Content-Type") == "" {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
	}
	w.WriteHeader(status)
	_, _ = w.Write(raw)
}

// encodeJSON writes v as the old runtime did: "<", ">", "&" and the line separators U+2028/U+2029 as they are, not
// escaped, so the bytes (and an ETag computed over them) are the old ones.
func encodeJSON(v any) []byte {
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	_ = enc.Encode(v)
	raw := bytes.TrimSuffix(buf.Bytes(), []byte("\n"))
	if !bytes.Contains(raw, []byte(`\u202`)) {
		return raw
	}
	out := make([]byte, 0, len(raw))
	for i := 0; i < len(raw); i++ {
		if raw[i] == '\\' && i+1 < len(raw) {
			if raw[i+1] == 'u' && i+5 < len(raw) && string(raw[i+2:i+5]) == "202" && (raw[i+5] == '8' || raw[i+5] == '9') {
				out = append(out, []byte(string(rune(0x2028+int(raw[i+5]-'8'))))...)
				i += 5
				continue
			}
			out = append(out, raw[i], raw[i+1])
			i++
			continue
		}
		out = append(out, raw[i])
	}
	return out
}

// AsRoutes turns JSON routes into gate routes: answered while the slice is on, shadowed while "<slice>-shadow" is.
func (f *Gate) AsRoutes(routes ...JSONRoute) []Route {
	out := make([]Route, 0, 2*len(routes))
	for _, jr := range routes {
		jr := jr
		out = append(out, Route{
			Slice: jr.Slice,
			Match: jr.Match,
			Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				status, v, h := jr.Compute(r)
				writeJSON(w, status, v, h)
			}),
		}, Route{
			Slice: jr.Slice + "-shadow",
			Match: func(r *http.Request) bool { return r.Method == http.MethodGet && jr.Match(r) },
			Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				f.shadow(w, r, jr)
			}),
		})
	}
	return out
}

// teeWriter keeps a copy of what the old runtime answered.
type teeWriter struct {
	http.ResponseWriter
	status int
	body   bytes.Buffer
}

func (t *teeWriter) WriteHeader(code int) {
	t.status = code
	t.ResponseWriter.WriteHeader(code)
}

func (t *teeWriter) Write(b []byte) (int, error) {
	if t.status == 0 {
		t.status = http.StatusOK
	}
	if t.body.Len() < 4<<20 {
		t.body.Write(b)
	}
	return t.ResponseWriter.Write(b)
}

func (t *teeWriter) Flush() {
	if fl, ok := t.ResponseWriter.(http.Flusher); ok {
		fl.Flush()
	}
}

func (f *Gate) shadow(w http.ResponseWriter, r *http.Request, jr JSONRoute) {
	tee := &teeWriter{ResponseWriter: w}
	start := time.Now()
	f.proxy.ServeHTTP(tee, r)
	f.count(r.URL.Path, time.Since(start), false)
	if tee.status == http.StatusNotModified {
		return
	}
	oldStatus, oldBody := tee.status, tee.body.Bytes()
	go func() {
		status, v, _ := jr.Compute(r)
		var newBody []byte
		if v != nil {
			newBody, _ = json.Marshal(v)
		}
		same, why := sameAnswer(oldStatus, oldBody, status, newBody)
		f.shadows.note(jr.Slice, same)
		if !same {
			agent.Log("warn", "shadow answer differs", agent.F{K: "slice", V: jr.Slice}, agent.F{K: "path", V: r.URL.RequestURI()},
				agent.F{K: "why", V: why}, agent.F{K: "old", V: clip(oldBody)}, agent.F{K: "go", V: clip(newBody)})
		}
	}()
}

func clip(b []byte) string {
	if len(b) > 600 {
		return string(b[:600]) + "…"
	}
	return string(b)
}

// sameAnswer compares as data: JSON without key order, numbers as numbers.
func sameAnswer(oldStatus int, oldBody []byte, status int, body []byte) (bool, string) {
	if oldStatus != status {
		return false, fmt.Sprintf("status %d vs %d", oldStatus, status)
	}
	var a, b any
	errA := json.Unmarshal(oldBody, &a)
	errB := json.Unmarshal(body, &b)
	if errA != nil || errB != nil {
		if bytes.Equal(bytes.TrimSpace(oldBody), bytes.TrimSpace(body)) {
			return true, ""
		}
		return false, "body"
	}
	if !reflect.DeepEqual(a, b) {
		return false, "json"
	}
	return true, ""
}
