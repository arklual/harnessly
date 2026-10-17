// Package agentdetect tells whether a coding agent (Claude Code, Codex) runs in a tab's terminal, which conversation
// it is in and whether that conversation can be resumed from its transcript.
package agentdetect

import (
	"errors"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"harnessly/internal/jscompat"
	"harnessly/internal/machine"
	"harnessly/internal/sessions"
)

// Provider is an agent the runtime knows.
type Provider struct {
	ID          string
	DisplayName string
	PanelType   string
}

var (
	Claude = Provider{ID: "claude", DisplayName: "Claude Code", PanelType: "claude-code"}
	Codex  = Provider{ID: "codex", DisplayName: "Codex", PanelType: "codex-cli"}
)

// Panes is what the detector asks the terminal multiplexer.
type Panes interface {
	HasSession(name string) bool
	PanePID(name string) int
}

// Procs reads the process table; the machine's by default.
type Procs struct {
	Children func(pid int) []int
	Args     func(pid int) (string, bool)
	Cwd      func(pid int) string
}

func machineProcs() Procs {
	return Procs{Children: machine.ChildPIDs, Args: machine.ProcessArgs, Cwd: machine.ProcessCwd}
}

// Detector looks at a tab's pane.
type Detector struct {
	Home  string
	Panes Panes
	Procs Procs
	Now   func() time.Time
}

func New(home string, panes Panes) *Detector {
	return &Detector{Home: home, Panes: panes, Procs: machineProcs(), Now: time.Now}
}

// Answer is what the page is told about a tab.
type Answer struct {
	Running   bool
	CheckedAt int64
	// SessionID is the conversation's id as the agent recorded it (normally a string), nil when not known.
	SessionID any
	Resumable bool
	Provider  *Provider
}

// JSON is the answer as the page reads it.
func (a Answer) JSON() map[string]any {
	out := map[string]any{"running": a.Running, "checkedAt": a.CheckedAt, "sessionId": a.SessionID}
	if a.Provider != nil {
		out["resumable"] = a.Resumable
		out["providerId"] = a.Provider.ID
		out["providerDisplayName"] = a.Provider.DisplayName
		out["providerPanelType"] = a.Provider.PanelType
	}
	return out
}

// ErrBadRecord: an agent's own record of a session cannot be read the way the previous runtime expected, which made
// it fail the request.
var ErrBadRecord = errors.New("agent session record without a working folder")

// session is what is found of the conversation an agent process runs.
type session struct {
	id        any
	jsonlPath string
}

// Check looks at the session's pane.
func (d *Detector) Check(name string) (Answer, error) {
	a := Answer{CheckedAt: d.Now().UnixMilli()}
	if !d.Panes.HasSession(name) {
		return a, nil
	}
	pane := d.Panes.PanePID(name)
	if pane <= 0 {
		return a, nil
	}
	children := d.Procs.Children(pane)
	if d.claudeRunning(children) {
		s, err := d.claudeSession(children)
		if err != nil {
			return a, err
		}
		return Answer{Running: true, CheckedAt: a.CheckedAt, SessionID: s.id, Resumable: s.jsonlPath != "", Provider: &Claude}, nil
	}
	if d.codexRunning(children) {
		s := d.codexSession(children)
		return Answer{Running: true, CheckedAt: a.CheckedAt, SessionID: s.id, Resumable: s.jsonlPath != "", Provider: &Codex}, nil
	}
	return a, nil
}

func (d *Detector) argsContain(pid int, word string) bool {
	args, ok := d.Procs.Args(pid)
	return ok && strings.Contains(args, word)
}

// withGrandchildren: an agent may run under a launcher, or start a child of its own, one level below the shell's.
func (d *Detector) withGrandchildren(children []int) []int {
	all := append([]int(nil), children...)
	for _, c := range children {
		all = append(all, d.Procs.Children(c)...)
	}
	return all
}

func exists(p string) bool {
	_, err := os.Stat(p)
	return err == nil
}

// ---- Claude Code

var (
	resumeArg       = regexp.MustCompile(`--resume` + jscompat.SpaceClass + `+([0-9a-f-]{36})`)
	claudeResumeArg = regexp.MustCompile(`claude` + jscompat.SpaceClass + `+--resume` + jscompat.SpaceClass + `+([0-9a-f-]{36})`)
	pidFileName     = regexp.MustCompile(`^\d+\.json$`)
)

// claudeRunning: one of the shell's own children has "claude" in its command line.
func (d *Detector) claudeRunning(children []int) bool {
	for _, pid := range children {
		if d.argsContain(pid, "claude") {
			return true
		}
	}
	return false
}

func (d *Detector) claudeDir() string { return filepath.Join(d.Home, ".claude") }

// pidFile is a sessions/<pid>.json record Claude Code keeps while it runs.
type pidFile struct {
	pid       int
	sessionID any
	cwd       any
}

func readPidFile(path string) (pidFile, bool) {
	raw, err := os.ReadFile(path)
	if err != nil {
		return pidFile{}, false
	}
	var rec map[string]any
	if jsonUnmarshal(raw, &rec) != nil || rec == nil {
		return pidFile{}, false
	}
	if !jscompat.Truthy(rec["pid"]) || !jscompat.Truthy(rec["sessionId"]) {
		return pidFile{}, false
	}
	pid, ok := rec["pid"].(float64)
	if !ok || pid != float64(int(pid)) {
		return pidFile{pid: -1, sessionID: rec["sessionId"], cwd: rec["cwd"]}, true
	}
	return pidFile{pid: int(pid), sessionID: rec["sessionId"], cwd: rec["cwd"]}, true
}

// pidFiles are the records of the given processes: looked up by name first (Claude names its file after its pid),
// every other file of the folder only when none is.
func (d *Detector) pidFiles(pids []int) []pidFile {
	dir := filepath.Join(d.claudeDir(), "sessions")
	wanted := map[int]bool{}
	for _, p := range pids {
		wanted[p] = true
	}
	var found []pidFile
	for _, p := range pids {
		if rec, ok := readPidFile(filepath.Join(dir, itoa(p)+".json")); ok && wanted[rec.pid] {
			found = append(found, rec)
		}
	}
	if len(found) > 0 {
		return found
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		return nil
	}
	for _, e := range entries {
		if !strings.HasSuffix(e.Name(), ".json") || pidFileName.MatchString(e.Name()) {
			continue
		}
		if rec, ok := readPidFile(filepath.Join(dir, e.Name())); ok && wanted[rec.pid] {
			found = append(found, rec)
		}
	}
	return found
}

func (d *Detector) transcript(cwd string, id any) string {
	p := filepath.Join(d.claudeDir(), "projects", sessions.ProjectName(cwd), jscompat.String(id)+".jsonl")
	if exists(p) {
		return p
	}
	return ""
}

// claudeSession finds the conversation: from the pid record of the Claude process among the pane's children and
// grandchildren, else from a `claude --resume <id>` command line.
func (d *Detector) claudeSession(children []int) (session, error) {
	if !exists(d.claudeDir()) || len(children) == 0 {
		return session{}, nil
	}
	all := d.withGrandchildren(children)
	for _, rec := range d.pidFiles(all) {
		args, ok := d.Procs.Args(rec.pid)
		if !ok || !strings.Contains(args, "claude") {
			continue // a stale record of a process that is gone or is something else now
		}
		cwd, isStr := rec.cwd.(string)
		if !isStr {
			return session{}, ErrBadRecord
		}
		s := session{id: rec.sessionID, jsonlPath: d.transcript(cwd, rec.sessionID)}
		if s.jsonlPath == "" {
			if m := resumeArg.FindStringSubmatch(args); m != nil {
				if p := d.transcript(cwd, m[1]); p != "" {
					s = session{id: m[1], jsonlPath: p}
				}
			}
		}
		return s, nil
	}
	for _, pid := range all {
		args, ok := d.Procs.Args(pid)
		if !ok || args == "" {
			continue
		}
		if m := claudeResumeArg.FindStringSubmatch(args); m != nil {
			cwd := d.Procs.Cwd(pid)
			if cwd == "" {
				return session{}, nil
			}
			return session{id: m[1], jsonlPath: d.transcript(cwd, m[1])}, nil
		}
	}
	return session{}, nil
}

// ---- Codex

const codexScanDays = 30

var codexResumeArg = regexp.MustCompile(`(?i)(resume|--resume-session-id)(?:=|` + jscompat.SpaceClass + `+)["']?([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})`)

// codexRunning: one of the shell's children or grandchildren has "codex" in its command line.
func (d *Detector) codexRunning(children []int) bool {
	if len(children) == 0 {
		return false
	}
	for _, pid := range d.withGrandchildren(children) {
		if d.argsContain(pid, "codex") {
			return true
		}
	}
	return false
}

func startsSpace(s string) bool {
	for _, r := range s {
		return jscompat.IsSpace(r)
	}
	return false
}

func endsSpace(s string) bool {
	if s == "" {
		return false
	}
	r := []rune(s)
	return jscompat.IsSpace(r[len(r)-1])
}

// codexResumeID is the session a Codex command line resumes (`resume <id>`, `--resume-session-id=<id>`), standing as
// a word of its own, optionally quoted.
func codexResumeID(args string) string {
	for from := 0; from < len(args); {
		m := codexResumeArg.FindStringSubmatchIndex(args[from:])
		if m == nil {
			return ""
		}
		start, idStart, idEnd := from+m[0], from+m[4], from+m[5]
		before := args[:start]
		rest := args[idEnd:]
		after := rest == "" || startsSpace(rest) || (rest[0] == '"' || rest[0] == '\'') && (len(rest) == 1 || startsSpace(rest[1:]))
		if (before == "" || endsSpace(before)) && after {
			return args[idStart:idEnd]
		}
		from = start + 1
	}
	return ""
}

func (d *Detector) codexSession(children []int) session {
	if !exists(filepath.Join(d.Home, ".codex")) {
		return session{}
	}
	all := d.withGrandchildren(children)
	for _, pid := range all {
		args, ok := d.Procs.Args(pid)
		if !ok || args == "" || !strings.Contains(args, "codex") {
			continue
		}
		id := codexResumeID(args)
		if id == "" {
			return session{}
		}
		root := filepath.Join(d.Home, ".codex", "sessions")
		for _, dir := range sessions.CodexDays(root, d.Now(), codexScanDays) {
			entries, err := os.ReadDir(dir)
			if err != nil {
				continue
			}
			for _, e := range entries {
				if !strings.HasSuffix(e.Name(), ".jsonl") || !strings.Contains(e.Name(), id) {
					continue
				}
				p := filepath.Join(dir, e.Name())
				if got, ok := sessions.CodexFirstLine(p); ok && got == id {
					return session{id: id, jsonlPath: p}
				}
			}
		}
		return session{id: id}
	}
	return session{}
}
