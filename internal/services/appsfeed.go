package services

import (
	"context"
	"encoding/json"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/ly-solutions/harnessly/internal/files"
	"github.com/ly-solutions/harnessly/internal/wire"
)

// The Apps screen's feed: the tracker's epics on the person and tasks that stand still, GitLab's merge requests waiting
// for the person's review and the ones that stand still. Read with the person's own tokens (the same files the task card
// and the merge request pane read); an app the machine has no address or token for says so, one that does not answer
// or refuses the token says that. Nothing here is invented: an empty section is what the service holds.

const (
	// appsStaleDays is how long a task or a merge request has to stand still to be listed as stale; appsStaleWindow how
	// far back the listing looks, so work abandoned for years does not bury what stopped last week.
	appsStaleDays   = 5
	appsStaleWindow = 60
	appsRows        = 6
	appsEpicRows    = 8
	appsTimeout     = 6 * time.Second
	appsMaxBytes    = 4 << 20
	// appsFresh is how long an app's answer is reused: two tabs, or a tab asking again, share one read.
	appsFresh = 30 * time.Second
	appsText  = 300
)

type appsEntry struct {
	feed wire.AppFeed
	at   time.Time
}

type appsState struct {
	mu    sync.Mutex
	locks map[wire.AppID]*sync.Mutex
	last  map[wire.AppID]appsEntry
}

func newAppsState() *appsState {
	return &appsState{
		locks: map[wire.AppID]*sync.Mutex{wire.AppTracker: {}, wire.AppGitLab: {}},
		last:  map[wire.AppID]appsEntry{},
	}
}

// appFailure is why an app could not be read.
type appFailure struct{ reason wire.AppReason }

func (e *appFailure) Error() string { return string(e.reason) }

func ptr[T any](v T) *T { return &v }

// Apps reads every app of the screen, in parallel. An answer is kept for appsFresh; one that is not ready is not kept, so
// a token put in place is taken on the next look.
func (s *Service) Apps(ctx context.Context) wire.AppsFeed {
	out := wire.AppsFeed{At: time.Now().UnixMilli(), StaleDays: appsStaleDays, Apps: make([]wire.AppFeed, len(wire.AppIDs))}
	var wg sync.WaitGroup
	for i, id := range wire.AppIDs {
		wg.Add(1)
		go func() {
			defer wg.Done()
			out.Apps[i] = s.app(ctx, id)
		}()
	}
	wg.Wait()
	return out
}

func (s *Service) app(ctx context.Context, id wire.AppID) wire.AppFeed {
	st := s.apps
	lock := st.locks[id]
	lock.Lock()
	defer lock.Unlock()
	st.mu.Lock()
	if e, ok := st.last[id]; ok && time.Since(e.at) < appsFresh {
		st.mu.Unlock()
		return e.feed
	}
	st.mu.Unlock()
	var feed wire.AppFeed
	switch id {
	case wire.AppTracker:
		feed = s.trackerFeed(context.WithoutCancel(ctx))
	default:
		feed = s.gitlabFeed(context.WithoutCancel(ctx))
	}
	st.mu.Lock()
	if feed.State == wire.AppReady {
		st.last[id] = appsEntry{feed: feed, at: time.Now()}
	} else {
		delete(st.last, id)
	}
	st.mu.Unlock()
	return feed
}

func appOff(id wire.AppID, reason wire.AppReason, host *string) wire.AppFeed {
	state := wire.AppOff
	if reason == wire.AppDenied || reason == wire.AppUnreachable {
		state = wire.AppFailed
	}
	return wire.AppFeed{ID: id, State: state, Reason: &reason, Host: host, Sections: []wire.AppSection{}}
}

func hostOf(origin string) *string {
	u, err := url.Parse(origin)
	if err != nil || u.Host == "" {
		return nil
	}
	return &u.Host
}

// readJSON reads one JSON answer of a service with a token; the failure says whether the token was refused.
func (s *Service) readJSON(ctx context.Context, target string, header http.Header, out any) error {
	resp, err := s.fetch(ctx, target, header, refuse, appsTimeout, appsMaxBytes)
	if resp == nil || err != nil || resp.tooBig {
		return &appFailure{wire.AppUnreachable}
	}
	switch {
	case resp.status == http.StatusUnauthorized || resp.status == http.StatusForbidden:
		return &appFailure{wire.AppDenied}
	case !resp.ok():
		return &appFailure{wire.AppUnreachable}
	}
	if json.Unmarshal([]byte(decodeText(resp.body)), out) != nil {
		return &appFailure{wire.AppUnreachable}
	}
	return nil
}

func failureOf(err error) wire.AppReason {
	if f, ok := err.(*appFailure); ok {
		return f.reason
	}
	return wire.AppUnreachable
}

// parallel runs the reads together and gives the first failure in the order they were listed.
func parallel(reads ...func() error) error {
	errs := make([]error, len(reads))
	var wg sync.WaitGroup
	for i, read := range reads {
		wg.Add(1)
		go func() {
			defer wg.Done()
			errs[i] = read()
		}()
	}
	wg.Wait()
	for _, err := range errs {
		if err != nil {
			return err
		}
	}
	return nil
}

// appText is a title or a name of a service bound for the page: controls out, one line, clipped; nil when nothing is left.
func appText(v string) *string {
	t := strings.TrimSpace(spaceRunRe.ReplaceAllString(cleanTaskText(v, appsText), " "))
	if t == "" {
		return nil
	}
	return &t
}

func millis(t time.Time) int64 { return max(0, t.UnixMilli()) }

// ── tracker ──

const trackerAppFields = "idReadable,summary,updated,customFields(name,value(name,fullName)),subtasks(issues(idReadable,resolved))"

type trackerIssue struct {
	ID      string `json:"idReadable"`
	Summary string `json:"summary"`
	Updated int64  `json:"updated"`
	Fields  []struct {
		Name  string `json:"name"`
		Value *struct {
			Name     string `json:"name"`
			FullName string `json:"fullName"`
		} `json:"value"`
	} `json:"customFields"`
	Subtasks *struct {
		Issues []struct {
			Resolved *int64 `json:"resolved"`
		} `json:"issues"`
	} `json:"subtasks"`
}

func (i trackerIssue) field(name string) (state, person *string) {
	for _, f := range i.Fields {
		if f.Name != name || f.Value == nil {
			continue
		}
		return appText(f.Value.Name), appText(f.Value.FullName)
	}
	return nil, nil
}

func (s *Service) trackerIssues(ctx context.Context, token, query string, top int) ([]trackerIssue, error) {
	target := s.trackerOrigin() + "/api/issues?query=" + files.EncodeURIComponent(query) + "&fields=" + files.EncodeURIComponent(trackerAppFields) + "&$top=" + itoa(top)
	var issues []trackerIssue
	err := s.readJSON(ctx, target, http.Header{"Accept": {"application/json"}, "Authorization": {"Bearer " + token}}, &issues)
	return issues, err
}

func (s *Service) trackerRows(issues []trackerIssue, tone wire.AppTone, epic bool) []wire.AppRow {
	rows := []wire.AppRow{}
	for _, i := range issues {
		title := appText(i.Summary)
		if !s.IsTaskKey(i.ID) || title == nil {
			continue
		}
		state, _ := i.field("State")
		_, person := i.field("Assignee")
		row := wire.AppRow{Key: i.ID, ID: i.ID, Title: *title, URL: s.trackerOrigin() + "/issue/" + i.ID, State: state, Person: person, UpdatedAt: millis(time.UnixMilli(i.Updated))}
		switch {
		case epic && state != nil && *state == "In Progress":
			row.Tone = ptr(wire.ToneAccent)
		case !epic:
			row.Tone = &tone
		}
		if epic && i.Subtasks != nil {
			p := wire.AppProgress{Total: len(i.Subtasks.Issues)}
			for _, c := range i.Subtasks.Issues {
				if c.Resolved != nil {
					p.Done++
				}
			}
			row.Progress = &p
		}
		rows = append(rows, row)
	}
	return rows
}

func (s *Service) trackerFeed(ctx context.Context) wire.AppFeed {
	if s.cfg.TrackerURL == "" {
		return appOff(wire.AppTracker, wire.AppNotConfigured, nil)
	}
	host := hostOf(s.trackerOrigin())
	token := s.trackerToken()
	if token == "" {
		return appOff(wire.AppTracker, wire.AppNoToken, host)
	}
	var epics, stale []trackerIssue
	err := parallel(
		func() (err error) {
			epics, err = s.trackerIssues(ctx, token, "Type: Epic for: me #Unresolved sort by: updated desc", appsEpicRows)
			return
		},
		func() (err error) {
			stale, err = s.trackerIssues(ctx, token, "#Unresolved -Epic -Idea State: {In Progress}, Testing updated: {minus "+itoa(appsStaleWindow)+"d} .. {minus "+itoa(appsStaleDays)+"d} sort by: updated desc", appsRows)
			return
		},
	)
	if err != nil {
		return appOff(wire.AppTracker, failureOf(err), host)
	}
	return wire.AppFeed{ID: wire.AppTracker, State: wire.AppReady, Host: host, Sections: []wire.AppSection{
		{ID: wire.SectionEpics, Rows: s.trackerRows(epics, wire.ToneAccent, true)},
		{ID: wire.SectionStale, Rows: s.trackerRows(stale, wire.ToneWarn, false)},
	}}
}

// ── GitLab ──

type gitlabMR struct {
	IID          int       `json:"iid"`
	Title        string    `json:"title"`
	WebURL       string    `json:"web_url"`
	UpdatedAt    time.Time `json:"updated_at"`
	TargetBranch string    `json:"target_branch"`
	HasConflicts bool      `json:"has_conflicts"`
	Author       *struct {
		Username string `json:"username"`
		Name     string `json:"name"`
	} `json:"author"`
	Reviewers  []struct{} `json:"reviewers"`
	References struct {
		Full string `json:"full"`
	} `json:"references"`
	Pipeline *struct {
		Status string `json:"status"`
	} `json:"head_pipeline"`
}

func (s *Service) gitlabMRs(ctx context.Context, a *access, query url.Values) ([]gitlabMR, error) {
	query.Set("scope", "all")
	query.Set("state", "opened")
	query.Set("order_by", "updated_at")
	query.Set("sort", "desc")
	query.Set("per_page", itoa(appsRows))
	var list []gitlabMR
	err := s.readJSON(ctx, s.gitlabBase(a.host)+"/merge_requests?"+query.Encode(), http.Header{"Private-Token": {a.token}, "Accept": {"application/json"}}, &list)
	return list, err
}

// projectOf is the repository's own name: the last part of `group/sub/project!12`.
func projectOf(full string) *string {
	path, _, _ := strings.Cut(full, "!")
	if i := strings.LastIndex(path, "/"); i >= 0 {
		path = path[i+1:]
	}
	return appText(path)
}

// mrFlag is what a merge request that stands still is stuck on.
func mrFlag(mr gitlabMR) wire.AppFlag {
	switch {
	case mr.HasConflicts:
		return wire.FlagConflict
	case mr.Pipeline != nil && mr.Pipeline.Status == "failed":
		return wire.FlagCIFailed
	case len(mr.Reviewers) == 0:
		return wire.FlagNoReviewer
	default:
		return wire.FlagOpen
	}
}

func (s *Service) mrRows(list []gitlabMR, review bool, skip map[string]bool) []wire.AppRow {
	rows := []wire.AppRow{}
	for _, mr := range list {
		title := appText(mr.Title)
		if title == nil || mr.IID < 1 || skip[mr.WebURL] {
			continue
		}
		row := wire.AppRow{Key: mr.WebURL, ID: "!" + itoa(mr.IID), Title: *title, URL: mr.WebURL, Project: projectOf(mr.References.Full),
			Target: appText(mr.TargetBranch), UpdatedAt: millis(mr.UpdatedAt)}
		if mr.Author != nil {
			row.Person = or2(appText(mr.Author.Name), appText(mr.Author.Username))
		}
		flag := wire.FlagReview
		if !review {
			flag = mrFlag(mr)
		}
		row.Flag = &flag
		switch flag {
		case wire.FlagReview:
			row.Tone = ptr(wire.ToneAccent)
		case wire.FlagConflict, wire.FlagCIFailed:
			row.Tone = ptr(wire.ToneWarn)
		}
		rows = append(rows, row)
	}
	return rows
}

func or2(a, b *string) *string {
	if a != nil {
		return a
	}
	return b
}

func (s *Service) gitlabFeed(ctx context.Context) wire.AppFeed {
	if len(s.cfg.GitLabHosts) == 0 {
		return appOff(wire.AppGitLab, wire.AppNotConfigured, nil)
	}
	host := s.cfg.GitLabHosts[0]
	token := s.gitlabToken(host)
	if token == "" {
		return appOff(wire.AppGitLab, wire.AppNoToken, &host)
	}
	a := &access{host: host, token: token}
	var me struct {
		Username string `json:"username"`
	}
	if err := s.readJSON(ctx, s.gitlabBase(host)+"/user", http.Header{"Private-Token": {token}, "Accept": {"application/json"}}, &me); err != nil {
		return appOff(wire.AppGitLab, failureOf(err), &host)
	}
	if me.Username == "" {
		return appOff(wire.AppGitLab, wire.AppUnreachable, &host)
	}
	now := time.Now().UTC()
	day := 24 * time.Hour
	var review, stale []gitlabMR
	err := parallel(
		func() (err error) {
			review, err = s.gitlabMRs(ctx, a, url.Values{"reviewer_username": {me.Username}})
			return
		},
		func() (err error) {
			stale, err = s.gitlabMRs(ctx, a, url.Values{
				"wip":            {"no"},
				"updated_after":  {now.Add(-appsStaleWindow * day).Format(time.RFC3339)},
				"updated_before": {now.Add(-appsStaleDays * day).Format(time.RFC3339)},
			})
			return
		},
	)
	if err != nil {
		return appOff(wire.AppGitLab, failureOf(err), &host)
	}
	// The person's own merge requests are not theirs to review; one waiting for review is not listed again as stale.
	mine := map[string]bool{}
	waiting := map[string]bool{}
	for _, mr := range review {
		if mr.Author != nil && mr.Author.Username == me.Username {
			mine[mr.WebURL] = true
		} else {
			waiting[mr.WebURL] = true
		}
	}
	return wire.AppFeed{ID: wire.AppGitLab, State: wire.AppReady, Host: &host, Sections: []wire.AppSection{
		{ID: wire.SectionReview, Rows: s.mrRows(review, true, mine)},
		{ID: wire.SectionStale, Rows: s.mrRows(stale, false, waiting)},
	}}
}
