package wirefake

import (
	"context"
	"sync"
	"time"

	"github.com/ly-solutions/harnessly/internal/wire"
)

// fakeStaleDays is how long a row stands still to be stale, as the fake says it.
const fakeStaleDays = 5

// appsFeed is the fake machine's Apps screen: a tracker with epics on the person and tasks that stand still, GitLab with
// merge requests to review and stale ones. The rows are the fake's own; an app the test turns off says why, as the
// runtime does.
type appsFeed struct {
	mu    sync.Mutex
	state map[wire.AppID]wire.AppState
}

var _ wire.AppsSource = (*appsFeed)(nil)

// Apps is the fake machine's Apps screen. Every app is ready until a test turns it off (control `apps`).
func (m *Machine) Apps() wire.AppsSource { return m.apps }

func newAppsFeed() *appsFeed {
	return &appsFeed{state: map[wire.AppID]wire.AppState{wire.AppTracker: wire.AppReady, wire.AppGitLab: wire.AppReady}}
}

func (f *appsFeed) set(app wire.AppID, state wire.AppState) {
	f.mu.Lock()
	f.state[app] = state
	f.mu.Unlock()
}

func (f *appsFeed) reset() {
	f.mu.Lock()
	f.state = map[wire.AppID]wire.AppState{wire.AppTracker: wire.AppReady, wire.AppGitLab: wire.AppReady}
	f.mu.Unlock()
}

func ptr[T any](v T) *T { return &v }

func ago(now time.Time, d time.Duration) int64 { return now.Add(-d).UnixMilli() }

func (f *appsFeed) Feed(_ context.Context) (wire.AppsFeed, error) {
	now := time.Now()
	const day = 24 * time.Hour
	tracker := wire.AppFeed{ID: wire.AppTracker, State: wire.AppReady, Host: ptr("tracker.example.com"), Sections: []wire.AppSection{
		{ID: wire.SectionEpics, Rows: []wire.AppRow{
			{Key: "TCK-2628", ID: "TCK-2628", Title: "Assistant: releases 1.56–1.62", URL: "https://tracker.example.com/issue/TCK-2628", State: ptr("In Progress"), Tone: ptr(wire.ToneAccent), Person: ptr("Sergey"), UpdatedAt: ago(now, 3*time.Hour), Progress: &wire.AppProgress{Done: 7, Total: 12}},
			{Key: "TCK-2902", ID: "TCK-2902", Title: "New analytics for the organizer", URL: "https://tracker.example.com/issue/TCK-2902", State: ptr("In Progress"), Tone: ptr(wire.ToneAccent), Person: ptr("Sergey"), UpdatedAt: ago(now, 26*time.Hour), Progress: &wire.AppProgress{Done: 3, Total: 9}},
			{Key: "TCK-2486", ID: "TCK-2486", Title: "Parser hub", URL: "https://tracker.example.com/issue/TCK-2486", State: ptr("New"), Person: ptr("Sergey"), UpdatedAt: ago(now, 4*day), Progress: &wire.AppProgress{Done: 0, Total: 5}},
		}},
		{ID: wire.SectionStale, Rows: []wire.AppRow{
			{Key: "TCK-3039", ID: "TCK-3039", Title: "Skeletons in the admin's order list", URL: "https://tracker.example.com/issue/TCK-3039", State: ptr("In Progress"), Tone: ptr(wire.ToneWarn), Person: ptr("Sergey"), UpdatedAt: ago(now, 9*day)},
			{Key: "TCK-2984", ID: "TCK-2984", Title: "Send tickets to the mail again", URL: "https://tracker.example.com/issue/TCK-2984", State: ptr("Testing"), Tone: ptr(wire.ToneWarn), Person: ptr("Sergey"), UpdatedAt: ago(now, 12*day)},
		}},
	}}
	gitlab := wire.AppFeed{ID: wire.AppGitLab, State: wire.AppReady, Host: ptr("gitlab.example.com"), Sections: []wire.AppSection{
		{ID: wire.SectionReview, Rows: []wire.AppRow{
			{Key: "https://gitlab.example.com/team/admin/-/merge_requests/502", ID: "!502", Title: "Refund filter by the new statuses", URL: "https://gitlab.example.com/team/admin/-/merge_requests/502", Flag: ptr(wire.FlagReview), Tone: ptr(wire.ToneAccent), Project: ptr("admin"), Person: ptr("Roma"), Target: ptr("main"), UpdatedAt: ago(now, 2*time.Hour)},
			{Key: "https://gitlab.example.com/team/sadist/-/merge_requests/499", ID: "!499", Title: "A batch of /v1/collect holds 50 events at most", URL: "https://gitlab.example.com/team/sadist/-/merge_requests/499", Flag: ptr(wire.FlagReview), Tone: ptr(wire.ToneAccent), Project: ptr("sadist"), Person: ptr("Kirill"), Target: ptr("main"), UpdatedAt: ago(now, 28*time.Hour)},
		}},
		{ID: wire.SectionStale, Rows: []wire.AppRow{
			{Key: "https://gitlab.example.com/team/clientka/-/merge_requests/478", ID: "!478", Title: "Offline ticket cache", URL: "https://gitlab.example.com/team/clientka/-/merge_requests/478", Flag: ptr(wire.FlagConflict), Tone: ptr(wire.ToneWarn), Project: ptr("clientka"), Person: ptr("Sergey"), Target: ptr("main"), UpdatedAt: ago(now, 6*day)},
			{Key: "https://gitlab.example.com/team/legalize/-/merge_requests/471", ID: "!471", Title: "Payout queue metrics", URL: "https://gitlab.example.com/team/legalize/-/merge_requests/471", Flag: ptr(wire.FlagCIFailed), Tone: ptr(wire.ToneWarn), Project: ptr("legalize"), Person: ptr("Roma"), Target: ptr("main"), UpdatedAt: ago(now, 8*day)},
			{Key: "https://gitlab.example.com/team/aphrodite/-/merge_requests/466", ID: "!466", Title: "Lazy route of the catalog", URL: "https://gitlab.example.com/team/aphrodite/-/merge_requests/466", Flag: ptr(wire.FlagNoReviewer), Project: ptr("aphrodite"), Person: ptr("Kirill"), Target: ptr("main"), UpdatedAt: ago(now, 11*day)},
		}},
	}}
	f.mu.Lock()
	defer f.mu.Unlock()
	out := wire.AppsFeed{At: now.UnixMilli(), StaleDays: fakeStaleDays, Apps: []wire.AppFeed{tracker, gitlab}}
	for i, app := range out.Apps {
		switch f.state[app.ID] {
		case wire.AppOff:
			out.Apps[i] = wire.AppFeed{ID: app.ID, State: wire.AppOff, Reason: ptr(wire.AppNoToken), Host: app.Host, Sections: []wire.AppSection{}}
		case wire.AppFailed:
			out.Apps[i] = wire.AppFeed{ID: app.ID, State: wire.AppFailed, Reason: ptr(wire.AppUnreachable), Host: app.Host, Sections: []wire.AppSection{}}
		}
	}
	return out, nil
}
