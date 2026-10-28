package sources

import (
	"sort"
	"strings"

	"github.com/ly-solutions/harnessly/internal/jsvalue"
	"github.com/ly-solutions/harnessly/internal/outputs"
	"github.com/ly-solutions/harnessly/internal/preview/weburl"
	"github.com/ly-solutions/harnessly/internal/wire"
)

// MadeLink is a document, a board or a design the conversation made, opened or changed. Ref is the page's address
// (a board keeps its ?k= key, which opens it) or the design's id.
type MadeLink struct {
	Kind  wire.MadeKind
	Ref   string
	Title string
	Op    wire.OutputOp
	At    wire.Ms
}

const (
	// madePendingMax bounds the calls waiting for their result; a transcript never lets one wait for long.
	madePendingMax = 1024
	madeMax        = 4096
)

// Made collects what a conversation made or touched: what package outputs tells of its calls (a published page, a
// page shown with `harnessly open`, a write into a design) and every page of the catalogue named by the link list of
// a successful tool result (a board made by a script, a page read back). A link only the agent's text or the person
// mentions is not one: it is quoted, not touched.
type Made struct {
	Links *Links

	pending map[string]outputs.Call
	byKey   map[string]*MadeLink
	order   []string
}

func (m *Made) config() outputs.Config {
	host := ""
	if m.Links != nil {
		host = m.Links.DocsHost
	}
	return outputs.Config{DocsHost: host}
}

func tsMs(e *jsvalue.Object) wire.Ms {
	f := toNumber(mustGet(e, "timestamp"))
	if f != f || f < 0 {
		return 0
	}
	return wire.Ms(f)
}

func mustGet(e *jsvalue.Object, k string) any {
	v, _ := e.Get(k)
	return v
}

// Add takes in the calls and results among entries.
func (m *Made) Add(entries []*jsvalue.Object) {
	for _, e := range entries {
		at := tsMs(e)
		switch e.String("type") {
		case "tool-call":
			m.call(e, at)
		case "tool-result":
			use := e.String("toolUseId")
			c, known := m.pending[use]
			delete(m.pending, use)
			if v, _ := e.Get("isError"); v == true {
				continue
			}
			var links []string
			for _, v := range e.Array("links") {
				if s, ok := v.(string); ok {
					links = append(links, s)
				}
			}
			if known {
				m.take(c, links, at)
			}
			m.takeLinks(links, at)
		case "exec-command-stream":
			if s := e.String("status"); s == "error" || s == "failed" {
				continue
			}
			links := outputs.LinksIn(e.String("stdout"))
			m.take(outputs.Call{Tool: "Bash", Command: e.String("command")}, links, at)
			m.takeLinks(links, at)
		}
	}
}

func (m *Made) call(e *jsvalue.Object, at wire.Ms) {
	tool := e.String("toolName")
	if p := e.String("filePath"); p != "" {
		switch tool {
		case "Write", "Edit", "MultiEdit", "NotebookEdit":
			if out, ok := outputs.Wrote(p, tool == "Write"); ok && out.Kind == wire.OutputDesign {
				m.put(MadeLink{Kind: wire.MadeDesign, Ref: out.Ref, Title: "", Op: wire.OutputChanged, At: at}, "design:"+out.Ref)
			}
		}
	}
	use := e.String("toolUseId")
	if use == "" {
		return
	}
	c := outputs.Call{Tool: tool}
	if v, ok := e.Get("publish"); ok {
		c.Publish, _ = v.(*jsvalue.Object)
	}
	if tool == "Bash" {
		c.Command = strings.TrimPrefix(e.String("summary"), "$ ")
	}
	if c.Publish == nil && c.Command == "" {
		return
	}
	if m.pending == nil || len(m.pending) >= madePendingMax {
		m.pending = map[string]outputs.Call{}
	}
	m.pending[use] = c
}

// take keeps the pages and designs a finished call made.
func (m *Made) take(c outputs.Call, links []string, at wire.Ms) {
	for _, out := range outputs.Of(m.config(), c, links) {
		switch out.Kind {
		case wire.OutputArtifact:
			op := out.Op
			if !outputs.Publishes(c) {
				op = wire.OutputChanged // shown, not made
			}
			m.page(out.Ref, out.Title, op, at)
		case wire.OutputDesign:
			m.put(MadeLink{Kind: wire.MadeDesign, Ref: out.Ref, Op: out.Op, At: at}, "design:"+out.Ref)
		}
	}
}

// takeLinks keeps every page of the catalogue the result names.
func (m *Made) takeLinks(links []string, at wire.Ms) {
	if m.Links == nil {
		return
	}
	for _, l := range links {
		if m.Links.docSlug(cleanURL(l)) != "" {
			m.page(l, "", wire.OutputChanged, at)
		}
	}
}

// page keeps one page of the catalogue, a board when its path says so; a claude.ai artifact counts as a document.
func (m *Made) page(ref, title string, op wire.OutputOp, at wire.Ms) {
	ref = cleanURL(ref)
	kind, key := wire.MadeDoc, "ref:"+ref
	if u, ok := weburl.Parse(ref); ok {
		if isBoardPath(u.Path) {
			kind = wire.MadeBoard
		}
		if m.Links != nil {
			if slug := m.Links.docSlug(ref); slug != "" {
				key = "doc:" + slug
			}
		}
	}
	if title == outputs.SlugOf(ref) {
		title = ""
	}
	m.put(MadeLink{Kind: kind, Ref: ref, Title: title, Op: op, At: at}, key)
}

// put adds a thing once: it keeps the newest time, a name once known, a board's key once seen, and «created» wins.
func (m *Made) put(l MadeLink, key string) {
	if m.byKey == nil {
		m.byKey = map[string]*MadeLink{}
	}
	have := m.byKey[key]
	if have == nil {
		if len(m.order) >= madeMax {
			return
		}
		c := l
		m.byKey[key] = &c
		m.order = append(m.order, key)
		return
	}
	newer := l.At > have.At
	if newer {
		have.At = l.At
	}
	// A board's key is what opens it: a link without one never replaces a link with one.
	keyed := func(ref string) bool { return strings.Contains(ref, "?k=") }
	if l.Kind != wire.MadeDesign && (keyed(l.Ref) || newer && !keyed(have.Ref)) {
		have.Ref = l.Ref
	}
	if have.Title == "" {
		have.Title = l.Title
	}
	if l.Op == wire.OutputCreated {
		have.Op = l.Op
	}
}

// List is the things, newest first.
func (m *Made) List() []MadeLink {
	out := make([]MadeLink, 0, len(m.order))
	for _, k := range m.order {
		out = append(out, *m.byKey[k])
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i].At > out[j].At })
	return out
}
