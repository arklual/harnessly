package machine

import (
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"

	"harnessly/internal/jscompat"
	"harnessly/internal/tmux"
)

// ProcessArgs is a process's command line as ps prints it (arguments joined by spaces); false when it cannot be read.
func ProcessArgs(pid int) (string, bool) { return processArgs(pid) }

// ProcessCwd is a process's working folder, or "" when it cannot be read.
func ProcessCwd(pid int) string {
	c, err := os.Readlink("/proc/" + strconv.Itoa(pid) + "/cwd")
	if err != nil {
		return ""
	}
	return c
}

func parsePids(s string) []int {
	var out []int
	for _, f := range strings.Fields(s) {
		if n, err := strconv.Atoi(f); err == nil {
			out = append(out, n)
		}
	}
	return out
}

// ChildPIDs are a process's children in pid order. They are listed per thread: a process that spawns from a worker
// thread has them under that thread. Without the per-thread lists (a kernel built without them) the process table is
// read instead, as pgrep -P does.
func ChildPIDs(parent int) []int {
	base := "/proc/" + strconv.Itoa(parent) + "/task"
	tasks, err := os.ReadDir(base)
	if err != nil {
		return []int{}
	}
	seen := map[int]bool{}
	out := []int{}
	missing := 0
	for _, t := range tasks {
		raw, err := os.ReadFile(filepath.Join(base, t.Name(), "children"))
		if err != nil {
			if os.IsNotExist(err) {
				missing++
			}
			continue
		}
		for _, pid := range parsePids(string(raw)) {
			if !seen[pid] {
				seen[pid] = true
				out = append(out, pid)
			}
		}
	}
	if len(tasks) > 0 && missing == len(tasks) {
		if _, err := os.Stat("/proc/" + strconv.Itoa(parent)); err != nil {
			return []int{}
		}
		return childrenFromTable(parent)
	}
	sort.Ints(out)
	return out
}

func childrenFromTable(parent int) []int {
	entries, _ := os.ReadDir("/proc")
	out := []int{}
	for _, e := range entries {
		pid, err := strconv.Atoi(e.Name())
		if err != nil {
			continue
		}
		if ppid, _, ok := statOf(pid); ok && ppid == parent {
			out = append(out, pid)
		}
	}
	sort.Ints(out)
	return out
}

// statOf reads a process's parent and start time from /proc/<pid>/stat.
func statOf(pid int) (ppid int, start int64, ok bool) {
	raw, err := os.ReadFile("/proc/" + strconv.Itoa(pid) + "/stat")
	if err != nil {
		return 0, 0, false
	}
	// The command name may hold spaces and parentheses: the fields start after the last ')'.
	s := string(raw)
	end := strings.LastIndexByte(s, ')')
	if end < 0 {
		return 0, 0, false
	}
	fields := strings.Fields(s[end+1:])
	if len(fields) < 20 {
		return 0, 0, false
	}
	ppid, _ = strconv.Atoi(fields[1])
	start, _ = strconv.ParseInt(fields[19], 10, 64)
	return ppid, start, true
}

// SessionDir is a tab session's working folder: its shell's, else tmux's idea of the pane; "" when neither is known.
func SessionDir(t *tmux.Tmux, session string) string {
	if pid := t.PanePID(session); pid > 0 {
		if c := ProcessCwd(pid); c != "" {
			return c
		}
	}
	return t.PanePath(session)
}

// DirCheck is the answer to "can this folder be a workspace".
type DirCheck struct {
	Valid         bool    `json:"valid"`
	Error         *string `json:"error,omitempty"`
	SuggestedName *string `json:"suggestedName,omitempty"` // "" for the root folder
}

func dirRefused(why string) DirCheck { return DirCheck{Error: &why} }

// DirMissing is the answer for a path that cannot be looked at.
func DirMissing() DirCheck { return dirRefused("Directory does not exist") }

// ValidateDirectory checks that dir exists and is a folder, and names a workspace after it.
func ValidateDirectory(dir string) DirCheck {
	st, err := os.Stat(dir)
	if err != nil {
		return DirMissing()
	}
	if !st.IsDir() {
		return dirRefused("Please enter a directory path, not a file")
	}
	name := jscompat.Basename(dir, "")
	return DirCheck{Valid: true, SuggestedName: &name}
}
