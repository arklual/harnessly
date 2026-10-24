package wire

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/url"

	"github.com/ly-solutions/harnessly/internal/agent"
)

// The Apps screen of «More»: what the person's tracker and GitLab hold that is worth taking into a chat — the epics on
// them, the merge requests waiting for their review, and what has stood still for days. Read from the services with the
// person's own tokens on this machine; an app the machine is not set up for says why instead of an empty list.

// AppID names an app of the screen.
type AppID string

const (
	AppTracker AppID = "tracker"
	AppGitLab  AppID = "gitlab"
)

// AppIDs is every AppID, in the schema's order (the order of the tabs).
var AppIDs = []AppID{AppTracker, AppGitLab}

// AppState is whether the machine could read an app: `ready` (the sections are the app's answer, any of them may be
// empty), `off` (the machine is not set up for it: no address or no token), `failed` (it is set up and did not answer).
type AppState string

const (
	AppReady  AppState = "ready"
	AppOff    AppState = "off"
	AppFailed AppState = "failed"
)

// AppStates is every AppState, in the schema's order.
var AppStates = []AppState{AppReady, AppOff, AppFailed}

// AppReason says why an app is not ready. `not-configured` and `no-token` go with `off`; `denied` (the service refused
// the token) and `unreachable` go with `failed`.
type AppReason string

const (
	AppNotConfigured AppReason = "not-configured"
	AppNoToken       AppReason = "no-token"
	AppDenied        AppReason = "denied"
	AppUnreachable   AppReason = "unreachable"
)

// AppReasons is every AppReason, in the schema's order.
var AppReasons = []AppReason{AppNotConfigured, AppNoToken, AppDenied, AppUnreachable}

// AppSectionID names a section of an app's feed: the epics on the person (tracker), the merge requests waiting for their
// review (GitLab), what has stood still for `staleDays` days (both).
type AppSectionID string

const (
	SectionEpics  AppSectionID = "epics"
	SectionReview AppSectionID = "review"
	SectionStale  AppSectionID = "stale"
)

// AppSectionIDs is every AppSectionID, in the schema's order.
var AppSectionIDs = []AppSectionID{SectionEpics, SectionReview, SectionStale}

// AppFlag is what a merge request is waiting for or stuck on.
type AppFlag string

const (
	FlagReview     AppFlag = "review"      // it waits for the person's review
	FlagConflict   AppFlag = "conflict"    // it cannot be merged: conflicts with its target
	FlagCIFailed   AppFlag = "ci-failed"   // its pipeline failed
	FlagNoReviewer AppFlag = "no-reviewer" // open, and nobody is asked to review it
	FlagOpen       AppFlag = "open"        // open and nothing else to say
)

// AppFlags is every AppFlag, in the schema's order.
var AppFlags = []AppFlag{FlagReview, FlagConflict, FlagCIFailed, FlagNoReviewer, FlagOpen}

// AppTone is how a row's status is coloured: `accent` for what is going on, `warn` for what is stuck.
type AppTone string

const (
	ToneAccent AppTone = "accent"
	ToneWarn   AppTone = "warn"
)

// AppTones is every AppTone, in the schema's order.
var AppTones = []AppTone{ToneAccent, ToneWarn}

// AppProgress is how many of an epic's tasks are done.
type AppProgress struct {
	Done  int `json:"done"`
	Total int `json:"total"`
}

// AppRow is a task or a merge request. `key` tells it from every other row of the screen (a merge request's link: `!12`
// repeats across projects), `id` is what the person reads (`TCK-2628`, `!502`). The tracker's rows carry its own `state`
// name, a merge request's carry a `flag`; `project` is the repository, `person` the assignee or the author, `target` the
// branch a merge request goes to, `progress` an epic's tasks. `updatedAt` is when it last moved (ms).
type AppRow struct {
	Key       string       `json:"key"`
	ID        string       `json:"id"`
	Title     string       `json:"title"`
	URL       string       `json:"url"`
	State     *string      `json:"state"`
	Flag      *AppFlag     `json:"flag"`
	Tone      *AppTone     `json:"tone"`
	Project   *string      `json:"project"`
	Person    *string      `json:"person"`
	Target    *string      `json:"target"`
	UpdatedAt int64        `json:"updatedAt"`
	Progress  *AppProgress `json:"progress"`
}

func (r AppRow) Validate() error {
	var link, progress error
	if u, err := url.Parse(r.URL); err != nil || (u.Scheme != "https" && u.Scheme != "http") || u.Host == "" {
		link = fmt.Errorf("url: %q is not a link", r.URL)
	}
	if r.Progress != nil && (r.Progress.Done < 0 || r.Progress.Total < r.Progress.Done) {
		progress = fmt.Errorf("progress: %d of %d", r.Progress.Done, r.Progress.Total)
	}
	var flag, tone error
	if r.Flag != nil {
		flag = in("flag", *r.Flag, AppFlags)
	}
	if r.Tone != nil {
		tone = in("tone", *r.Tone, AppTones)
	}
	return errors.Join(need("key", r.Key), need("id", r.ID), need("title", r.Title), link, needPtr("state", r.State),
		flag, tone, needPtr("project", r.Project), needPtr("person", r.Person), needPtr("target", r.Target),
		nonNegative("updatedAt", r.UpdatedAt), progress)
}

// AppSection is a titled run of rows; the page words the title by `id`.
type AppSection struct {
	ID   AppSectionID `json:"id"`
	Rows []AppRow     `json:"rows"`
}

func (s AppSection) Validate() error {
	return errors.Join(in("id", s.ID, AppSectionIDs), each("rows", s.Rows))
}

// AppFeed is one app's answer. `host` is the service the machine reads it from (null while none is named); `reason`
// is set exactly when the app is not ready, and then there are no sections.
type AppFeed struct {
	ID       AppID        `json:"id"`
	State    AppState     `json:"state"`
	Reason   *AppReason   `json:"reason"`
	Host     *string      `json:"host"`
	Sections []AppSection `json:"sections"`
}

func (f AppFeed) Validate() error {
	var reason error
	switch {
	case f.State == AppReady && f.Reason != nil:
		reason = errors.New("reason: a ready app has none")
	case f.State != AppReady && f.Reason == nil:
		reason = errors.New("reason: none")
	case f.State != AppReady && len(f.Sections) > 0:
		reason = errors.New("sections: an app that is not ready has none")
	case f.Reason != nil:
		reason = in("reason", *f.Reason, AppReasons)
	}
	return errors.Join(in("id", f.ID, AppIDs), in("state", f.State, AppStates), reason, needPtr("host", f.Host), each("sections", f.Sections))
}

// AppsFeed is the answer of GET /api/v2/apps: every app of the screen, in the order of the tabs. `staleDays` is how
// long a task or merge request has to stand still to be listed as stale.
type AppsFeed struct {
	At        int64     `json:"at"`
	StaleDays int       `json:"staleDays"`
	Apps      []AppFeed `json:"apps"`
}

func (a AppsFeed) Validate() error {
	var days error
	if a.StaleDays < 1 {
		days = fmt.Errorf("staleDays: %d is below 1", a.StaleDays)
	}
	return errors.Join(nonNegative("at", a.At), days, each("apps", a.Apps))
}

// AppsSource reads the apps. It never waits longer than its own budget: an app that does not answer in time is `failed`.
type AppsSource interface {
	Feed(ctx context.Context) (AppsFeed, error)
}

// apps serves GET /api/v2/apps. It reads and changes nothing, so it needs no guard against other origins.
func (s *Server) apps(w http.ResponseWriter, r *http.Request) {
	if s.Apps == nil {
		refuse(w, RefuseNotFound)
		return
	}
	if r.Method != http.MethodGet {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}
	feed, err := s.Apps.Feed(r.Context())
	if err != nil {
		agent.Log("warn", "v2: the apps feed failed", agent.F{K: "error", V: err.Error()})
		refuse(w, RefuseInternal)
		return
	}
	s.writeChecked(w, r, feed)
}
