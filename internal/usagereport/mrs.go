package usagereport

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"

	"github.com/ly-solutions/harnessly/internal/hubproto"
	"github.com/ly-solutions/harnessly/internal/jsonlog"
)

// Merge requests a session touched. Claude Code writes a pr-link entry only for what it recognises in `git push`
// output; agents create and merge requests through the GitLab API (curl, scripts, glab, an MCP server) as well, and
// those leave no entry. So the facts also keep the requests a Bash call or a merge-request MCP call created or pushed
// to, read from its command and its output. Only keys (hubproto.MRKey) are kept, never the text.

var (
	// mrAPIProject: …/projects/<id or url-encoded path>/merge_requests, not followed by a path or a word (checked by hand:
	// RE2 has no look-ahead).
	mrAPIProject = regexp.MustCompile(`/projects/([^/\s"'\\]+)/merge_requests`)
	mrIID        = regexp.MustCompile(`"iid"\s*:\s*(\d+)`)
	mrCreateCmd  = regexp.MustCompile(`merge_request\.create|glab\s+mr\s+create`)
	mrAPIWrite   = regexp.MustCompile(`(?i)-X\s*POST|--request[\s=]+POST|--data\b|--data-(?:raw|binary|urlencode)\b|\s-d\s|\s-F\s|--form\b|--json\b|\s-f\s+source_branch|method\s*=\s*['"]POST|\.post\(`)
	mrAPIRead    = regexp.MustCompile(`--get\b|\s-G\s`)
	mrPushNotice = regexp.MustCompile(`View merge request for`)
	mrHost       = regexp.MustCompile(`https?://([^/\s"'\\]+)`)
)

// mcpHead is how much of an MCP answer is read for addresses.
const mcpHead = 2000

// MRsOfCall is the merge requests a Bash call created or pushed to, read from its command and its output.
func MRsOfCall(command, output string) []string {
	project := ""
	for _, m := range mrAPIProject.FindAllStringSubmatchIndex(command, -1) {
		if end := m[1]; end < len(command) && (command[end] == '/' || isWord(command[end])) {
			continue
		}
		project = command[m[2]:m[3]]
		break
	}
	created := mrCreateCmd.MatchString(command) || (project != "" && mrAPIWrite.MatchString(command) && !mrAPIRead.MatchString(command))
	if !created && !mrPushNotice.MatchString(output) {
		return nil
	}
	keys := hubproto.MRKeysIn(output)
	if len(keys) == 0 && project != "" {
		if m := mrIID.FindStringSubmatch(output); m != nil {
			host := "gitlab"
			if h := mrHost.FindStringSubmatch(command); h != nil {
				host = h[1]
			}
			keys = append(keys, hubproto.MRKey(host, project, m[1]))
		}
	}
	return keys
}

func isWord(b byte) bool {
	return b == '_' || b >= '0' && b <= '9' || b >= 'a' && b <= 'z' || b >= 'A' && b <= 'Z'
}

// MRsOfMCP is the merge requests the answer of a merge-request MCP call names (save_merge_request creates or changes
// one; the answer carries its address).
func MRsOfMCP(verb, output string) []string {
	if verb != "save_merge_request" {
		return nil
	}
	if len(output) > mcpHead {
		output = output[:mcpHead]
	}
	return hubproto.MRKeysIn(output)
}

// mrKeysOfUse reads a finished, successful call's merge requests.
func mrKeysOfUse(u toolUse, output string) []string {
	switch u.kind {
	case ToolBash:
		return MRsOfCall(u.command, output)
	case ToolMCP:
		return MRsOfMCP(u.verb, output)
	}
	return nil
}

// PRKeys are the merge request keys a facts' pr-link addresses name, and the addresses that are not GitLab merge
// requests (counted as they were, never sent to the hub).
func PRKeys(prs []string) (keys, other []string) {
	for _, u := range prs {
		if k := hubproto.MRKeyOfURL(u); k != "" {
			keys = append(keys, k)
		} else {
			other = append(other, u)
		}
	}
	return keys, other
}

// The merge request keys of a transcript are kept beside the facts file, not in it: that file's format is the previous
// runtime's and the golden tests hold it byte for byte. An entry is valid while the transcript's size and time are the
// ones the facts file has for it; a transcript with none is read again, a few at a time (backfillPerPass), newest first,
// so that adding this does not make every machine parse every transcript at once.

// MRSuffix names the file next to a facts file that holds the keys.
const MRSuffix = ".mrs"

// backfillPerPass bounds how many already-known transcripts a pass reads again to find their merge requests.
const backfillPerPass = 20

type mrEntry struct {
	Size    float64  `json:"size"`
	MtimeMs float64  `json:"mtimeMs"`
	Keys    []string `json:"keys"`
}

type mrFile struct {
	Version int                `json:"version"`
	Files   map[string]mrEntry `json:"files"`
}

func readMRs(path string) map[string]mrEntry {
	raw, err := os.ReadFile(path + MRSuffix)
	if err != nil {
		return nil
	}
	var f mrFile
	if json.Unmarshal(raw, &f) != nil || f.Version != 1 {
		return nil
	}
	return f.Files
}

func writeMRs(path string, files map[string]mrEntry) {
	raw, err := json.Marshal(mrFile{Version: 1, Files: files})
	if err == nil {
		tmp := fmt.Sprintf("%s%s.%d.tmp", path, MRSuffix, os.Getpid())
		if err = os.MkdirAll(filepath.Dir(path), 0o755); err == nil {
			if err = os.WriteFile(tmp, raw, 0o600); err == nil {
				err = os.Rename(tmp, path+MRSuffix)
			}
		}
	}
	if err != nil {
		jsonlog.Log("warn", "usage merge request keys write failed", jsonlog.F{K: "error", V: err.Error()})
	}
}

// applyMRs gives the facts the keys kept for them, when the entry is of the same file state.
func applyMRs(files map[string]*cachedFile, kept map[string]mrEntry) {
	for name, f := range files {
		if e, ok := kept[name]; ok && e.Size == f.size && e.MtimeMs == f.mtimeMs && f.facts != nil {
			f.facts.MRKeys = append([]string{}, e.Keys...)
		}
	}
}

// bashCommand keeps a Bash call's command until its result comes.
func bashCommand(input []byte) string {
	s, _ := objectOf(input).str("command")
	return s
}

// mcpVerb is the tool of an MCP name `mcp__<server>__<verb>`.
func mcpVerb(name string) string {
	rest := strings.TrimPrefix(name, "mcp__")
	_, verb, _ := strings.Cut(rest, "__")
	return verb
}
