package main

import (
	"context"
	"net/url"
	"os/exec"
	"regexp"
	"sort"
	"strings"

	"github.com/ly-solutions/harnessly/internal/convo"
	"github.com/ly-solutions/harnessly/internal/panel"
	"github.com/ly-solutions/harnessly/internal/sources"
	"github.com/ly-solutions/harnessly/internal/wire"
)

// v2Open is where a chip or a link of a conversation opens (GET /api/v2/conversations/{id}/open): the rules of the
// agent's open command (internal/panel), so the person's click and the agent's command land in the same tab. `!12`
// alone names no project: it is the merge request !12 the conversation has linked to (the latest, when several
// projects have one), else the one of the GitLab project the conversation's folder is a checkout of.
type v2Open struct {
	record  func(conv string) (wire.Conversation, bool)
	targets panel.Targets
	// mrLinks are the merge request links of a transcript (internal/sources), oldest first; nil reads none.
	mrLinks func(transcript string) []string
	// remotes are the remote URLs of the checkout at a folder; nil reads them with git.
	remotes func(ctx context.Context, dir string) []string
}

var mrRef = regexp.MustCompile(`^!(\d{1,6})$`)

func (o v2Open) Open(ctx context.Context, conv, ref string) (wire.OpenTarget, error) {
	rec, ok := o.record(conv)
	if !ok {
		return wire.OpenTarget{}, convo.ErrNotFound
	}
	if m := mrRef.FindStringSubmatch(ref); m != nil {
		linked := o.linked(rec.TranscriptPath, m[1])
		project := o.project(ctx, rec.Cwd)
		switch {
		case linked != "":
			ref = linked
		case project != "":
			ref = project + "/-/merge_requests/" + m[1]
		default:
			return wire.OpenTarget{}, wire.ErrNothingToOpen
		}
	}
	tab, target := o.targets.Classify(ref)
	if tab == "" {
		return wire.OpenTarget{}, wire.ErrNothingToOpen
	}
	return wire.OpenTarget{Tab: wire.OpenTab(tab), Target: target}, nil
}

var mrOfLink = regexp.MustCompile(`^(https://[^/]+/.+?/-/merge_requests/(\d+))(?:[/?#]|$)`)

// linked is the latest merge request link of the transcript numbered iid, "" for none.
func (o v2Open) linked(transcript, iid string) string {
	if o.mrLinks == nil || transcript == "" {
		return ""
	}
	links := o.mrLinks(transcript)
	for i := len(links) - 1; i >= 0; i-- {
		if m := mrOfLink.FindStringSubmatch(links[i]); m != nil && m[2] == iid {
			return m[1]
		}
	}
	return ""
}

// project is https://<host>/<path> of the first remote of the checkout on a GitLab server of the deployment; "" for none.
func (o v2Open) project(ctx context.Context, dir string) string {
	if dir == "" {
		return ""
	}
	remotes := o.remotes
	if remotes == nil {
		remotes = gitRemotes
	}
	for _, raw := range remotes(ctx, dir) {
		host, path := remoteProject(raw)
		for _, h := range o.targets.GitLabHosts {
			if host != "" && host == h {
				return "https://" + host + "/" + path
			}
		}
	}
	return ""
}

var scpRemote = regexp.MustCompile(`^[\w.-]+@([\w.-]+):(.+)$`)

// remoteProject is the host and the project path of a remote URL: https://host/g/p.git, ssh://git@host[:port]/g/p.git
// or git@host:g/p.git.
func remoteProject(raw string) (host, path string) {
	raw = strings.TrimSpace(raw)
	if m := scpRemote.FindStringSubmatch(raw); m != nil {
		host, path = m[1], m[2]
	} else if u, err := url.Parse(raw); err == nil && u.Host != "" {
		host, path = u.Hostname(), u.Path
	} else {
		return "", ""
	}
	path = strings.TrimSuffix(strings.Trim(path, "/"), ".git")
	if path == "" || strings.Contains(path, "..") {
		return "", ""
	}
	return strings.ToLower(host), path
}

func gitRemotes(ctx context.Context, dir string) []string {
	out, err := exec.CommandContext(ctx, "git", "-C", dir, "config", "--get-regexp", `^remote\..*\.url$`).Output()
	if err != nil {
		return nil
	}
	var urls []string
	for _, line := range strings.Split(strings.TrimSpace(string(out)), "\n") {
		if _, u, ok := strings.Cut(line, " "); ok {
			urls = append(urls, u)
		}
	}
	return urls
}

// transcriptMRs reads the merge request links of a transcript the way the pane's sources list does.
func transcriptMRs(home string) func(string) []string {
	rt := &sources.Route{Links: sourceLinks(), Home: home}
	return func(path string) []string {
		res, found, failed := rt.Read(path, "")
		if !found || failed {
			return nil
		}
		links := append([]sources.Link(nil), res.Links...)
		sort.SliceStable(links, func(i, j int) bool { return links[i].Timestamp < links[j].Timestamp })
		var out []string
		for _, l := range links {
			if l.Kind == "mr" {
				out = append(out, l.URL)
			}
		}
		return out
	}
}
