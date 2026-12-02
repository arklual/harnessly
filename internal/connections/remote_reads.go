package connections

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
)

// The reads of a connection as tools, for the agents of the person's other machines (HRN-1873): the machine that keeps
// the connection's keys answers them through the hub, and the keys never leave it. Only reads: nothing here changes the
// tracker or the wiki.

// ReadTool is one read of a connection as a tool: its name, what it does and its arguments' JSON schema.
type ReadTool struct {
	Name        string
	Description string
	InputSchema json.RawMessage
}

var issueTools = []ReadTool{
	{"projects", "List the projects (spaces, teams) of the tracker.", json.RawMessage(`{"type":"object","properties":{}}`)},
	{"search_issues", "Search issues. text is free text; native is a query in the tracker's own language (JQL, YouTrack query) and wins over the other filters.",
		json.RawMessage(`{"type":"object","properties":{"text":{"type":"string"},"mine":{"type":"boolean"},"open":{"type":"boolean"},"project":{"type":"string"},"native":{"type":"string"},"limit":{"type":"integer"}}}`)},
	{"issue", "Read one issue by its key, with its description and last comments.",
		json.RawMessage(`{"type":"object","properties":{"key":{"type":"string"}},"required":["key"]}`)},
}

var pageTools = []ReadTool{
	{"search_pages", "Search wiki pages. native is a query in the wiki's own language (CQL) and wins over text.",
		json.RawMessage(`{"type":"object","properties":{"text":{"type":"string"},"project":{"type":"string"},"native":{"type":"string"},"limit":{"type":"integer"}}}`)},
	{"page", "Read one wiki page by its id.", json.RawMessage(`{"type":"object","properties":{"id":{"type":"string"}},"required":["id"]}`)},
}

// ReadTools are the reads a connection offers: issues for a tracker, pages for a wiki.
func (s *Service) ReadTools(c Conn) []ReadTool {
	var out []ReadTool
	if c.Has(Issues) {
		out = append(out, issueTools...)
	}
	if c.Has(Pages) {
		out = append(out, pageTools...)
	}
	return out
}

// CallRead makes one read of ReadTools and answers it as JSON text.
func (s *Service) CallRead(ctx context.Context, c Conn, tool string, args json.RawMessage) (string, error) {
	var a struct {
		Text    string `json:"text"`
		Mine    bool   `json:"mine"`
		Open    bool   `json:"open"`
		Project string `json:"project"`
		Native  string `json:"native"`
		Limit   int    `json:"limit"`
		Key     string `json:"key"`
		ID      string `json:"id"`
	}
	if len(args) != 0 && string(args) != "null" {
		if err := json.Unmarshal(args, &a); err != nil {
			return "", errors.New("the arguments are not an object")
		}
	}
	q := Query{Text: strings.TrimSpace(a.Text), Mine: a.Mine, Open: a.Open, Project: strings.TrimSpace(a.Project), Native: strings.TrimSpace(a.Native), Limit: a.Limit}
	var out any
	var err error
	switch tool {
	case "projects", "search_issues", "issue":
		var src IssueSource
		if !c.Has(Issues) {
			return "", fmt.Errorf("%w: %s has no issues", ErrUnsupported, c.Kind)
		}
		if src, err = s.Issues(c); err != nil {
			return "", err
		}
		switch tool {
		case "projects":
			out, err = src.Projects(ctx)
		case "search_issues":
			out, err = src.Search(ctx, q)
		default:
			if a.Key = strings.TrimSpace(a.Key); a.Key == "" {
				return "", errors.New("key is required")
			}
			out, err = src.Issue(ctx, a.Key)
		}
	case "search_pages", "page":
		var src PageSource
		if !c.Has(Pages) {
			return "", fmt.Errorf("%w: %s has no pages", ErrUnsupported, c.Kind)
		}
		if src, err = s.Pages(c); err != nil {
			return "", err
		}
		if tool == "search_pages" {
			out, err = src.SearchPages(ctx, q)
		} else {
			if a.ID = strings.TrimSpace(a.ID); a.ID == "" {
				return "", errors.New("id is required")
			}
			out, err = src.Page(ctx, a.ID)
		}
	default:
		return "", fmt.Errorf("%w: no tool %q", ErrUnsupported, tool)
	}
	if err != nil {
		return "", err
	}
	b, err := json.Marshal(out)
	if err != nil {
		return "", err
	}
	if string(b) == "null" {
		b = []byte("[]")
	}
	return string(b), nil
}
