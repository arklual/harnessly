package services

import (
	"context"
	"net/http"
	"net/http/httptest"
	"regexp"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/ly-solutions/harnessly/internal/wire"
)

// appsRig is a tracker and a GitLab on one test server; each answers what the test sets.
type appsRig struct {
	srv                       *httptest.Server
	hits                      atomic.Int32
	tracker, gitlab, userCode int
	mu                        sync.Mutex // the feed asks the tracker in parallel
	queries                   []string
}

func newAppsRig(t *testing.T) *appsRig {
	t.Helper()
	r := &appsRig{tracker: 200, gitlab: 200, userCode: 200}
	r.srv = httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		r.hits.Add(1)
		w.Header().Set("Content-Type", "application/json")
		switch req.Host {
		case "tracker.example.com":
			if req.Header.Get("Authorization") != "Bearer tracker-secret" {
				w.WriteHeader(401)
				return
			}
			if r.tracker != 200 {
				w.WriteHeader(r.tracker)
				return
			}
			q := req.URL.Query().Get("query")
			r.mu.Lock()
			r.queries = append(r.queries, q)
			r.mu.Unlock()
			if strings.Contains(q, "Type: Epic") {
				_, _ = w.Write([]byte(`[
					{"idReadable":"TCK-2628","summary":"  An epic \u0007with\n   noise ","updated":1792800000000,
					 "customFields":[{"name":"State","value":{"name":"In Progress"}},{"name":"Assignee","value":{"fullName":"Ann Lee"}}],
					 "subtasks":{"issues":[{"resolved":1},{"resolved":null},{"resolved":2}]}},
					{"idReadable":"NOPE-1","summary":"Not a task of this tracker","updated":1,"customFields":[]},
					{"idReadable":"TCK-2486","summary":"A new epic","updated":1792700000000,"customFields":[{"name":"State","value":{"name":"New"}},{"name":"Assignee","value":null}],"subtasks":{"issues":[]}}
				]`))
				return
			}
			_, _ = w.Write([]byte(`[{"idReadable":"TCK-3039","summary":"Stuck task","updated":1791900000000,"customFields":[{"name":"State","value":{"name":"Testing"}},{"name":"Assignee","value":{"fullName":"Bob"}}]}]`))
		case "gitlab.example.com":
			if req.Header.Get("Private-Token") != "gitlab-secret" {
				w.WriteHeader(401)
				return
			}
			if req.URL.Path == "/api/v4/user" {
				if r.userCode != 200 {
					w.WriteHeader(r.userCode)
					return
				}
				_, _ = w.Write([]byte(`{"username":"me"}`))
				return
			}
			if r.gitlab != 200 {
				w.WriteHeader(r.gitlab)
				return
			}
			if req.URL.Query().Get("reviewer_username") == "me" {
				_, _ = w.Write([]byte(`[
					{"iid":502,"title":"Review me","web_url":"https://gitlab.example.com/team/sub/api/-/merge_requests/502","updated_at":"2026-10-24T01:00:00.000+03:00","target_branch":"main","author":{"username":"bob","name":"Bob"},"reviewers":[{}],"references":{"full":"team/sub/api!502"}},
					{"iid":7,"title":"My own","web_url":"https://gitlab.example.com/team/web/-/merge_requests/7","updated_at":"2026-10-24T01:00:00Z","author":{"username":"me","name":"Me"},"reviewers":[{}],"references":{"full":"team/web!7"}}
				]`))
				return
			}
			_, _ = w.Write([]byte(`[
				{"iid":502,"title":"Review me","web_url":"https://gitlab.example.com/team/sub/api/-/merge_requests/502","updated_at":"2026-10-01T00:00:00Z","author":{"username":"bob","name":"Bob"},"reviewers":[{}],"references":{"full":"team/sub/api!502"}},
				{"iid":478,"title":"Conflicting","web_url":"https://gitlab.example.com/team/clientka/-/merge_requests/478","updated_at":"2026-10-01T00:00:00Z","target_branch":"main","has_conflicts":true,"author":{"username":"ann","name":""},"reviewers":[],"references":{"full":"team/clientka!478"}},
				{"iid":471,"title":"Red pipeline","web_url":"https://gitlab.example.com/team/legalize/-/merge_requests/471","updated_at":"2026-10-01T00:00:00Z","author":{"username":"ann","name":"Ann"},"reviewers":[{}],"head_pipeline":{"status":"failed"},"references":{"full":"team/legalize!471"}},
				{"iid":466,"title":"Nobody looks","web_url":"https://gitlab.example.com/team/aphrodite/-/merge_requests/466","updated_at":"2026-10-01T00:00:00Z","author":{"username":"ann","name":"Ann"},"reviewers":[],"references":{"full":"team/aphrodite!466"}},
				{"iid":465,"title":"Waits for a verdict","web_url":"https://gitlab.example.com/team/aphrodite/-/merge_requests/465","updated_at":"2026-10-01T00:00:00Z","author":{"username":"ann","name":"Ann"},"reviewers":[{}],"references":{"full":"team/aphrodite!465"}}
			]`))
		default:
			w.WriteHeader(404)
		}
	}))
	t.Cleanup(r.srv.Close)
	return r
}

func (r *appsRig) service(t *testing.T, mutate func(*Config)) *Service {
	t.Helper()
	t.Setenv("YOUTRACK_TOKEN", "tracker-secret")
	t.Setenv("GITLAB_SELF_TOKEN", "gitlab-secret")
	cfg := Config{Transport: tlsTo(r.srv), TrackerURL: "https://tracker.example.com", GitLabHosts: []string{"gitlab.example.com"},
		TaskKey: regexp.MustCompile(`^(TCK|EXP)-[0-9]+$`)}
	if mutate != nil {
		mutate(&cfg)
	}
	return New(cfg)
}

func appOf(t *testing.T, feed wire.AppsFeed, id wire.AppID) wire.AppFeed {
	t.Helper()
	if err := feed.Validate(); err != nil {
		t.Fatalf("the feed is out of contract: %v", err)
	}
	for _, a := range feed.Apps {
		if a.ID == id {
			return a
		}
	}
	t.Fatalf("no %s in the feed", id)
	return wire.AppFeed{}
}

func rowsOf(t *testing.T, a wire.AppFeed, id wire.AppSectionID) []wire.AppRow {
	t.Helper()
	for _, s := range a.Sections {
		if s.ID == id {
			return s.Rows
		}
	}
	t.Fatalf("no section %s", id)
	return nil
}

func TestAppsReadTheTrackerAndGitLab(t *testing.T) {
	r := newAppsRig(t)
	s := r.service(t, nil)
	feed := s.Apps(context.Background())
	if feed.StaleDays != appsStaleDays || len(feed.Apps) != 2 {
		t.Fatalf("%+v", feed)
	}

	tracker := appOf(t, feed, wire.AppTracker)
	if tracker.State != wire.AppReady || tracker.Host == nil || *tracker.Host != "tracker.example.com" {
		t.Fatalf("%+v", tracker)
	}
	epics := rowsOf(t, tracker, wire.SectionEpics)
	if len(epics) != 2 {
		t.Fatalf("a key of no known space is not a task: %+v", epics)
	}
	first := epics[0]
	if first.ID != "TCK-2628" || first.Title != "An epic with noise" {
		t.Errorf("title: %q", first.Title)
	}
	if first.URL != "https://tracker.example.com/issue/TCK-2628" || first.State == nil || *first.State != "In Progress" || first.Person == nil || *first.Person != "Ann Lee" {
		t.Errorf("%+v", first)
	}
	if first.Progress == nil || first.Progress.Done != 2 || first.Progress.Total != 3 || first.Tone == nil || *first.Tone != wire.ToneAccent {
		t.Errorf("progress and tone: %+v", first)
	}
	if epics[1].Person != nil || epics[1].Tone != nil || epics[1].Progress == nil || epics[1].Progress.Total != 0 {
		t.Errorf("an unassigned epic that is new: %+v", epics[1])
	}
	stale := rowsOf(t, tracker, wire.SectionStale)
	if len(stale) != 1 || stale[0].Tone == nil || *stale[0].Tone != wire.ToneWarn || stale[0].Progress != nil {
		t.Errorf("%+v", stale)
	}
	r.mu.Lock()
	queries := strings.Join(r.queries, "\n")
	r.mu.Unlock()
	if !strings.Contains(queries, "for: me") || !strings.Contains(queries, "{minus 5d}") {
		t.Errorf("queries: %q", queries)
	}

	gitlab := appOf(t, feed, wire.AppGitLab)
	if gitlab.State != wire.AppReady || *gitlab.Host != "gitlab.example.com" {
		t.Fatalf("%+v", gitlab)
	}
	review := rowsOf(t, gitlab, wire.SectionReview)
	if len(review) != 1 || review[0].ID != "!502" || *review[0].Flag != wire.FlagReview || *review[0].Project != "api" || *review[0].Person != "Bob" || *review[0].Target != "main" {
		t.Errorf("the person's own merge request is not theirs to review: %+v", review)
	}
	if review[0].UpdatedAt != time.Date(2026, 10, 23, 22, 0, 0, 0, time.UTC).UnixMilli() {
		t.Errorf("updatedAt: %d", review[0].UpdatedAt)
	}
	got := map[string]wire.AppFlag{}
	for _, row := range rowsOf(t, gitlab, wire.SectionStale) {
		got[row.ID] = *row.Flag
	}
	want := map[string]wire.AppFlag{"!478": wire.FlagConflict, "!471": wire.FlagCIFailed, "!466": wire.FlagNoReviewer, "!465": wire.FlagOpen}
	if len(got) != len(want) {
		t.Fatalf("a merge request that waits for review is not listed twice: %v", got)
	}
	for id, flag := range want {
		if got[id] != flag {
			t.Errorf("%s: %s, want %s", id, got[id], flag)
		}
	}
	conflicting := rowsOf(t, gitlab, wire.SectionStale)[0]
	if *conflicting.Person != "ann" || conflicting.Tone == nil || *conflicting.Tone != wire.ToneWarn {
		t.Errorf("an author without a name is the login: %+v", conflicting)
	}
}

func TestAppsSayWhyTheyAreNotThere(t *testing.T) {
	r := newAppsRig(t)
	reason := func(a wire.AppFeed, state wire.AppState, want wire.AppReason) {
		t.Helper()
		if a.State != state || a.Reason == nil || *a.Reason != want || len(a.Sections) != 0 {
			t.Errorf("%s: %+v", a.ID, a)
		}
	}

	bare := New(Config{Transport: tlsTo(r.srv)}).Apps(context.Background())
	reason(appOf(t, bare, wire.AppTracker), wire.AppOff, wire.AppNotConfigured)
	reason(appOf(t, bare, wire.AppGitLab), wire.AppOff, wire.AppNotConfigured)
	if appOf(t, bare, wire.AppTracker).Host != nil {
		t.Error("no address named, no host")
	}

	t.Setenv("YOUTRACK_TOKEN", "")
	t.Setenv("GITLAB_SELF_TOKEN", "")
	named := New(Config{Transport: tlsTo(r.srv), Home: t.TempDir(), TrackerURL: "https://tracker.example.com", GitLabHosts: []string{"gitlab.example.com"}})
	feed := named.Apps(context.Background())
	reason(appOf(t, feed, wire.AppTracker), wire.AppOff, wire.AppNoToken)
	reason(appOf(t, feed, wire.AppGitLab), wire.AppOff, wire.AppNoToken)
	if h := appOf(t, feed, wire.AppTracker).Host; h == nil || *h != "tracker.example.com" {
		t.Errorf("the host is said with the missing token: %v", h)
	}

	// A token the service refuses, and a service that is down.
	t.Setenv("YOUTRACK_TOKEN", "wrong")
	t.Setenv("GITLAB_SELF_TOKEN", "wrong")
	refused := New(Config{Transport: tlsTo(r.srv), TrackerURL: "https://tracker.example.com", GitLabHosts: []string{"gitlab.example.com"}}).Apps(context.Background())
	reason(appOf(t, refused, wire.AppTracker), wire.AppFailed, wire.AppDenied)
	reason(appOf(t, refused, wire.AppGitLab), wire.AppFailed, wire.AppDenied)

	down := newAppsRig(t)
	down.tracker, down.gitlab = 502, 500
	feed = down.service(t, nil).Apps(context.Background())
	reason(appOf(t, feed, wire.AppTracker), wire.AppFailed, wire.AppUnreachable)
	reason(appOf(t, feed, wire.AppGitLab), wire.AppFailed, wire.AppUnreachable)

	gone := newAppsRig(t)
	svc := gone.service(t, nil)
	gone.srv.Close()
	feed = svc.Apps(context.Background())
	reason(appOf(t, feed, wire.AppTracker), wire.AppFailed, wire.AppUnreachable)
}

// A ready answer is shared for a while; one that failed is asked again at once, so a token put in place is taken.
func TestAppsAnswersAreKeptOnlyWhenReady(t *testing.T) {
	r := newAppsRig(t)
	s := r.service(t, nil)
	s.Apps(context.Background())
	after := r.hits.Load()
	s.Apps(context.Background())
	if r.hits.Load() != after {
		t.Fatalf("a second look within the minute reads nothing: %d then %d", after, r.hits.Load())
	}

	r.tracker = 503
	s.apps.mu.Lock()
	for id, e := range s.apps.last {
		e.at = e.at.Add(-appsFresh - time.Second)
		s.apps.last[id] = e
	}
	s.apps.mu.Unlock()
	if a := appOf(t, s.Apps(context.Background()), wire.AppTracker); a.State != wire.AppFailed {
		t.Fatalf("%+v", a)
	}
	before := r.hits.Load()
	r.tracker = 200
	if a := appOf(t, s.Apps(context.Background()), wire.AppTracker); a.State != wire.AppReady {
		t.Fatalf("a failure is not kept: %+v", a)
	}
	if r.hits.Load() == before {
		t.Fatal("the tracker was not asked again")
	}
}
