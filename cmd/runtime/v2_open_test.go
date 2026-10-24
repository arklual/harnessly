package main

import (
	"context"
	"errors"
	"regexp"
	"testing"

	"github.com/ly-solutions/harnessly/internal/panel"
	"github.com/ly-solutions/harnessly/internal/wire"
)

func TestV2OpenTakesTheMergeRequestOfTheChatsCheckout(t *testing.T) {
	o := v2Open{
		record: func(conv string) (wire.Conversation, bool) {
			return wire.Conversation{Cwd: "/w/" + conv, TranscriptPath: "/t/" + conv}, conv != "gone"
		},
		mrLinks: func(path string) []string {
			if path != "/t/talk" {
				return nil
			}
			return []string{"https://gitlab.example.org/a/old/-/merge_requests/9", "https://gitlab.example.org/a/b/-/merge_requests/42",
				"https://gitlab.example.org/a/new/-/merge_requests/9/diffs"}
		},
		targets: panel.Targets{GitLabHosts: []string{"gitlab.example.org"}, TrackerHosts: []string{"tracker.example.org"},
			TaskKey: regexp.MustCompile(`^TCK-\d+$`)},
		remotes: func(_ context.Context, dir string) []string {
			if dir == "/w/plain" || dir == "/w/talk" {
				return []string{"https://github.com/o/r.git"}
			}
			return []string{"https://github.com/o/r.git", "git@gitlab.example.org:group/sub/proj.git"}
		},
	}
	cases := []struct{ conv, ref, tab, target string }{
		{"c1", "!42", "gitlab", "https://gitlab.example.org/group/sub/proj/-/merge_requests/42"},
		{"talk", "!9", "gitlab", "https://gitlab.example.org/a/new/-/merge_requests/9"},
		{"talk", "!42", "gitlab", "https://gitlab.example.org/a/b/-/merge_requests/42"},
		{"c1", "TCK-7", "task", "TCK-7"},
		{"c1", "https://tracker.example.org/issue/TCK-7", "task", "TCK-7"},
		{"c1", "https://example.com/", "browser", "https://example.com/"},
	}
	for _, c := range cases {
		got, err := o.Open(context.Background(), c.conv, c.ref)
		if err != nil || string(got.Tab) != c.tab || got.Target != c.target {
			t.Errorf("Open(%s, %q) = %+v %v, want %s %s", c.conv, c.ref, got, err, c.tab, c.target)
		}
	}
	if _, err := o.Open(context.Background(), "plain", "!43"); !errors.Is(err, wire.ErrNothingToOpen) {
		t.Errorf("a checkout without a GitLab remote opens %v", err)
	}
	if _, err := o.Open(context.Background(), "c1", "WORD-1"); !errors.Is(err, wire.ErrNothingToOpen) {
		t.Errorf("an unknown key opens %v", err)
	}
	if _, err := o.Open(context.Background(), "gone", "TCK-1"); err == nil {
		t.Error("a conversation that is not here opens")
	}
}

func TestRemoteProject(t *testing.T) {
	for raw, want := range map[string]string{
		"https://gitlab.example.org/g/p.git":        "gitlab.example.org g/p",
		"ssh://git@gitlab.example.org:2222/g/p.git": "gitlab.example.org g/p",
		"git@gitlab.example.org:g/p":                "gitlab.example.org g/p",
		"/local/path":                               " ",
	} {
		h, p := remoteProject(raw)
		if h+" "+p != want {
			t.Errorf("remoteProject(%q) = %q %q", raw, h, p)
		}
	}
}
