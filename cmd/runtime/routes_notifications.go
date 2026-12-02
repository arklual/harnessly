package main

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	_ "github.com/jackc/pgx/v5/stdlib"
	_ "modernc.org/sqlite"

	"github.com/ly-solutions/harnessly/internal/agent"
	"github.com/ly-solutions/harnessly/internal/gate"
	"github.com/ly-solutions/harnessly/internal/notices"
	"github.com/ly-solutions/harnessly/internal/noticeslot"
	"github.com/ly-solutions/harnessly/internal/push"
	"github.com/ly-solutions/harnessly/internal/safego"
	"github.com/ly-solutions/harnessly/internal/sameorigin"
)

// HRN-1421, stage 4. The person's notices (what the window shows, what they read, their switches) and the smart
// notice's open questions live in a database of the runtime (internal/notices): SQLite beside the data, or the
// Postgres of RUNTIME_STORE_DB. A runtime with no hub always serves them; under a hub whose switch hub-notices is on
// the hub answers the same routes from its own database, and the runtime's copy is what an off switch falls back to.

// slotPerson is the store's person for the slot's questions: they belong to the machine, not to a person.
const slotPerson = "_slot"

var (
	noticeOnce sync.Once
	noticeSvc  *notices.Service
)

// noticeStore opens the runtime's notices store once. A database that cannot be opened is said in the log and leaves
// the service nil: the routes then answer 503 and the page keeps its localStorage cache and the old poll.
func noticeStore(dataDir string) *notices.Service {
	noticeOnce.Do(func() {
		var db *sql.DB
		var pg bool
		var err error
		if url := strings.TrimSpace(os.Getenv("RUNTIME_STORE_DB")); strings.HasPrefix(url, "postgres://") || strings.HasPrefix(url, "postgresql://") {
			pg = true
			db, err = sql.Open("pgx", url)
		} else {
			if err = os.MkdirAll(dataDir, 0o700); err == nil {
				db, err = sql.Open("sqlite", "file:"+filepath.Join(dataDir, "notices.db")+"?_pragma=journal_mode(WAL)&_pragma=busy_timeout(5000)&_pragma=synchronous(NORMAL)")
			}
		}
		if err == nil {
			if !pg {
				db.SetMaxOpenConns(1)
			}
			ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
			defer cancel()
			err = notices.EnsureSchema(ctx, db)
		}
		if err != nil {
			agent.Log("warn", "notices store not opened", agent.F{K: "error", V: err.Error()})
			return
		}
		noticeSvc = notices.New(notices.NewSQL(notices.Wrap(db, pg)))
		noticeSvc.Now = time.Now
		// What a restart left open was asked of a call that is gone: it is over.
		_, _ = noticeSvc.Store.ReadAll(context.Background(), slotPerson, time.Now().UnixMilli())
		_ = noticeSvc.Store.Prune(context.Background(), time.Now().Add(-30*24*time.Hour).UnixMilli())
	})
	return noticeSvc
}

// journalSlot writes the slot's questions into the store as they open and end, in order, off the slot's lock.
func journalSlot(svc *notices.Service) func(event string, n noticeslot.Notice, status string) {
	type job struct {
		event  string
		n      noticeslot.Notice
		status string
	}
	jobs := make(chan job, 256)
	go func() {
		for j := range jobs {
			ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
			switch j.event {
			case "open":
				if j.n.Kind.Waits() {
					doc, _ := json.Marshal(j.n)
					_, _ = svc.Store.Put(ctx, slotPerson, notices.Item{Key: j.n.ID, Chat: j.n.Conversation, At: j.n.CreatedAt, Doc: doc})
				}
			case "end":
				_, _ = svc.Store.MarkRead(ctx, slotPerson, []string{j.n.ID}, time.Now().UnixMilli())
			}
			cancel()
		}
	}()
	return func(event string, n noticeslot.Notice, status string) {
		select {
		case jobs <- job{event, n, status}:
		default: // a full queue drops the record; the question itself is unaffected
		}
	}
}

func notificationRoutes(d deps) []gate.Route {
	svc := noticeStore(d.DataDir)
	if svc != nil {
		noticeSlot.Journal = journalSlot(svc)
		prev := noticeSlot.Changed
		noticeSlot.Changed = func() {
			if prev != nil {
				prev()
			}
			svc.Bus.Publish(slotPerson, notices.Event{Type: "slot"})
		}
	}
	base := platformAPI + "/notifications"
	stream := platformAPI + "/notices/stream"
	guard := func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if svc == nil {
				secretJSON(w, http.StatusServiceUnavailable, map[string]string{"error": "no-store"})
				return
			}
			if r.Method != http.MethodGet && sameorigin.Refuse(w, r) {
				return
			}
			if !d.SessionOK(r) {
				secretJSON(w, http.StatusUnauthorized, map[string]string{"error": "Unauthorized"})
				return
			}
			next.ServeHTTP(w, r)
		})
	}
	var handler http.Handler
	if svc != nil {
		handler = svc.Handler(func(r *http.Request) (string, bool) { return noticePerson(d, r), true })
	}
	strip := func(r *http.Request) *http.Request {
		r2 := r.Clone(r.Context())
		for _, pre := range []string{"/agents" + base, base} {
			if strings.HasPrefix(r.URL.Path, pre) {
				r2.URL.Path = strings.TrimPrefix(r.URL.Path, pre)
				break
			}
		}
		if r2.URL.Path == "" {
			r2.URL.Path = "/"
		}
		r2.URL.RawPath = ""
		return r2
	}
	return []gate.Route{
		{Match: func(r *http.Request) bool {
			return pathIs(r, base) || pathIs(r, "/agents"+base) || strings.HasPrefix(r.URL.Path, base+"/") || strings.HasPrefix(r.URL.Path, "/agents"+base+"/")
		}, Handler: guard(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			in := strip(r)
			news := hubNewsOf(in)
			rec := &statusTap{ResponseWriter: w}
			handler.ServeHTTP(rec, in)
			if news != nil && rec.status < 300 {
				pushHubNews(d, *news)
			}
		}))},
		{Match: func(r *http.Request) bool { return pathIs(r, stream) || pathIs(r, "/agents"+stream) },
			Handler: guard(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if !svc.Stream(w, r, slotPerson) {
					secretJSON(w, http.StatusInternalServerError, map[string]string{"error": "no-stream"})
				}
			}))},
	}
}

// noticePerson is whose notices a request reads: the person its session was signed for, never a word of the request.
// A session the hub opened for a person carries their email; the machine's own login (and the agent's) is "local".
func noticePerson(d deps, r *http.Request) string {
	if d.Claims != nil {
		if sub, ok := d.Claims(r)["sub"].(string); ok {
			sub = strings.ToLower(strings.TrimSpace(sub))
			if strings.Contains(sub, "@") && len(sub) <= 254 {
				return sub
			}
		}
	}
	return "local"
}

// hubNews is a news the hub put into this machine's notices for a person (a request for access to a design, a comment
// or a mention on it, internal/hub/api/machine_notice.go): no chat makes it, so no turn of an agent pushes it.
type hubNews struct {
	Key   string
	Title string
	Text  string
	Link  string
}

// hubNewsOf reads a POST /items of the hub (from "hub", kind "access"); nil for every other request. The body is put back.
func hubNewsOf(r *http.Request) *hubNews {
	if r.Method != http.MethodPost || r.URL.Path != "/items" || r.Body == nil {
		return nil
	}
	raw, err := io.ReadAll(io.LimitReader(r.Body, 64<<10))
	r.Body = io.NopCloser(bytes.NewReader(raw))
	if err != nil {
		return nil
	}
	var in struct {
		From string `json:"from"`
		Doc  struct {
			Key, Kind, Title, Text, Link, ChatID string
		} `json:"doc"`
	}
	if json.Unmarshal(raw, &in) != nil || in.From != "hub" || in.Doc.Kind != "access" || in.Doc.Key == "" {
		return nil
	}
	return &hubNews{Key: in.Doc.Key, Title: in.Doc.Title, Text: in.Doc.Text, Link: in.Doc.Link}
}

// pushHubNews sends the news to the person's browsers subscribed to this machine that are not looking at the app now
// (the page in front sounds it itself): a tap opens the page it is about.
func pushHubNews(d deps, n hubNews) {
	h := hookConfigFromEnv(d.ConfigFile)
	if h.PushSubject == "" || h.PushTagPrefix == "" {
		return
	}
	sender := newSharedPusher(d.DataDir, h)
	msg := push.Message{Kind: "access", Title: push.Clip(n.Title, 90), Body: push.Clip(n.Text, 180), ConversationTitle: n.Title,
		Detail: push.Clip(n.Text, 180), Tag: sender.TagPrefix() + "hub-" + n.Key, At: time.Now().UnixMilli(), URL: n.Link}
	safego.Go("hub news push", func() {
		for _, sub := range push.SelectTargets(sender.Store.Subscriptions(), sender.Store.Visible()) {
			if st, _ := sender.Send(sub, msg); st == http.StatusGone || st == http.StatusNotFound {
				_ = sender.Store.Remove(sub.Endpoint)
			}
		}
	})
}

// statusTap keeps the status the store answered.
type statusTap struct {
	http.ResponseWriter
	status int
}

func (t *statusTap) WriteHeader(code int) {
	t.status = code
	t.ResponseWriter.WriteHeader(code)
}

func (t *statusTap) Write(b []byte) (int, error) {
	if t.status == 0 {
		t.status = http.StatusOK
	}
	return t.ResponseWriter.Write(b)
}

func (t *statusTap) Flush() {
	if f, ok := t.ResponseWriter.(http.Flusher); ok {
		f.Flush()
	}
}
