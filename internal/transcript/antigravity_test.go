package transcript

import (
	"os"
	"path/filepath"
	"reflect"
	"testing"
)

const agUser = `{"step_index":0,"source":"USER_EXPLICIT","type":"USER_INPUT","status":"DONE","created_at":"2026-11-18T15:43:36Z","content":"<USER_REQUEST>hello</USER_REQUEST><ADDITIONAL_METADATA>secret</ADDITIONAL_METADATA>"}` + "\n"
const agReply = `{"step_index":1,"source":"MODEL","type":"PLANNER_RESPONSE","status":"DONE","thinking":"hmm","content":"hi","model":"gemini-test","tool_calls":[{"name":"generate_image","args":{"Prompt":"mug"}}]}` + "\n"
const agResult = `{"step_index":2,"source":"MODEL","type":"GENERIC","status":"DONE","content":"Generated image","media":[{"mime_type":"image/jpeg","uri":"file:///tmp/mug.jpg"}]}` + "\n"

func TestAntigravityNormalization(t *testing.T) {
	entries := ParseAntigravityContent(agUser + agReply + agResult)
	if len(entries) != 5 {
		t.Fatalf("entries: %d", len(entries))
	}
	if entries[0].String("text") != "hello" {
		t.Fatal(entries[0])
	}
	want := []string{"user-message", "thinking", "assistant-message", "tool-call", "tool-result"}
	for i, e := range entries {
		if e.String("type") != want[i] {
			t.Fatal(e)
		}
		if e.String("status") == "DONE" {
			t.Fatal("native DONE leaked")
		}
	}
	if entries[3].String("toolUseId") != "agy-2" || entries[4].String("toolUseId") != "agy-2" {
		t.Fatal("call and result not paired by step", entries[3], entries[4])
	}
	if got, _ := entries[4].Get("imagePaths"); !reflect.DeepEqual(got, []any{"/tmp/mug.jpg"}) {
		t.Fatal(got)
	}
	ignored := `{"source":"SYSTEM","type":"SYSTEM_MESSAGE","content":"not user"}` + "\n" + "broken\n" + `{"source":"FUTURE","type":"USER_INPUT","content":"not user"}` + "\n"
	if len(ParseAntigravityContent(ignored)) != 0 {
		t.Fatal("unknown/system record became message")
	}
	if len(ParseAntigravityContent(agUser[:len(agUser)-1])) != 0 {
		t.Fatal("partial last line consumed")
	}
}

func TestAntigravityPaging(t *testing.T) {
	path := filepath.Join(t.TempDir(), "transcript.jsonl")
	content := agUser + agReply + agResult
	if err := os.WriteFile(path, []byte(content), 0600); err != nil {
		t.Fatal(err)
	}
	all := ParseAntigravityContent(content)
	tail := ReadAntigravityTail(path, 1, filepath.Dir(path))
	before := ReadAntigravityBefore(path, tail.StartByteOffset, 100, filepath.Dir(path))
	got := append(before.Entries, tail.Entries...)
	if len(got) != len(all) {
		t.Fatalf("paged %d all %d", len(got), len(all))
	}
	for i := range all {
		if got[i].String("id") != all[i].String("id") {
			t.Fatal("unstable page ids")
		}
	}
	inc := ParseAntigravityAppended([]byte(agReply+"{partial"), int64(len(agUser)))
	if inc.NewOffset != int64(len(agUser+agReply)) || len(inc.NewEntries) != 3 {
		t.Fatal(inc)
	}
	for i, e := range inc.NewEntries {
		if e.String("id") != all[i+1].String("id") {
			t.Fatal("unstable incremental ids")
		}
	}
}

func TestAntigravityRootConfinement(t *testing.T) {
	root := t.TempDir()
	outside := filepath.Join(t.TempDir(), "outside.jsonl")
	if err := os.WriteFile(outside, []byte(agUser), 0600); err != nil {
		t.Fatal(err)
	}
	for _, path := range []string{outside, filepath.Join(root, "..", filepath.Base(outside))} {
		if f, err := OpenAntigravity(path, root); err == nil {
			f.Close()
			t.Fatal("outside path accepted", path)
		}
	}
	link := filepath.Join(root, "transcript.jsonl")
	if err := os.Symlink(outside, link); err != nil {
		t.Fatal(err)
	}
	if c := ReadAntigravityTail(link, 100, root); len(c.Entries) != 0 {
		t.Fatal("symlink escape read")
	}
	if err := os.Remove(link); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(link, []byte(agReply), 0600); err != nil {
		t.Fatal(err)
	}
	f, err := OpenAntigravity(link, root)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	if err := os.Remove(link); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(outside, link); err != nil {
		t.Fatal(err)
	}
	buf := make([]byte, len(agReply))
	if _, err := f.ReadAt(buf, 0); err != nil || string(buf) != agReply {
		t.Fatal("opened descriptor changed", err)
	}
	if c := ReadAntigravityBefore(link, -1, 100, root); len(c.Entries) != 0 {
		t.Fatal("replacement symlink read")
	}
	if c := ReadAntigravityTail(outside, 100, ""); len(c.Entries) != 0 {
		t.Fatal("empty root accepted")
	}
}

func TestAntigravityBridgeRetryIsNoUserMessage(t *testing.T) {
	line := `{"step_index":0,"source":"USER_EXPLICIT","type":"USER_INPUT","status":"DONE","created_at":"2026-11-18T15:43:36Z","content":"<USER_REQUEST><harnessly-retry/> Continue.</USER_REQUEST>"}` + "\n"
	for _, e := range ParseAntigravityContent(line) {
		if e.String("type") == "user-message" {
			t.Fatal("the bridge's continuation showed as the person's message")
		}
	}
}

func TestAntigravityUserMediaImages(t *testing.T) {
	withText := `{"step_index":0,"source":"USER_EXPLICIT","type":"USER_INPUT","status":"DONE","created_at":"2026-12-03T15:01:28Z","content":"<USER_REQUEST>look</USER_REQUEST><ADDITIONAL_METADATA>meta</ADDITIONAL_METADATA>","media":[{"mime_type":"image/jpeg","uri":"/home/u/.gemini/antigravity-cli/brain/c1/.user_uploaded/a.jpg"},{"mime_type":"image/png","uri":"file:///home/u/.gemini/antigravity-cli/brain/c1/.user_uploaded/b.png"}]}` + "\n"
	imageOnly := `{"step_index":1,"source":"USER_EXPLICIT","type":"USER_INPUT","status":"DONE","created_at":"2026-12-03T15:02:00Z","content":"<USER_REQUEST></USER_REQUEST>","media":[{"mime_type":"image/png","uri":"/home/u/.gemini/antigravity-cli/brain/c1/.user_uploaded/c.png"}]}` + "\n"
	entries := ParseAntigravityContent(withText + imageOnly)
	if len(entries) != 2 {
		t.Fatalf("entries: %d", len(entries))
	}
	if entries[0].String("text") != "look" {
		t.Fatalf("text: %q", entries[0].String("text"))
	}
	got0, _ := entries[0].Get("images")
	want0 := []any{"/home/u/.gemini/antigravity-cli/brain/c1/.user_uploaded/a.jpg", "/home/u/.gemini/antigravity-cli/brain/c1/.user_uploaded/b.png"}
	if !reflect.DeepEqual(got0, want0) {
		t.Fatalf("images[0]: got %v, want %v", got0, want0)
	}
	got1, _ := entries[1].Get("images")
	want1 := []any{"/home/u/.gemini/antigravity-cli/brain/c1/.user_uploaded/c.png"}
	if !reflect.DeepEqual(got1, want1) {
		t.Fatalf("images[1]: got %v, want %v", got1, want1)
	}
}

// Native calls are told as Claude Code's tools, each paired with its own result by step, the plan as tasks.
func TestAntigravityToolsLikeClaude(t *testing.T) {
	line := func(s string) string { return s + "\n" }
	content := line(`{"step_index":4,"source":"MODEL","type":"PLANNER_RESPONSE","status":"DONE","model":"gemini-test","input_tokens":10,"tool_calls":[`+
		`{"name":"run_command","args":{"CommandLine":"\"ls -la\"","toolSummary":"\"List files\"","WaitMsBeforeAsync":"500"}},`+
		`{"name":"read_file","args":{"Path":"\"/srv/example/a.go\"","StartLine":"10","EndLine":"19"}},`+
		`{"name":"edit_file","args":{"Path":"\"/srv/example/a.go\"","Target":"\"old\"","Replacement":"\"new\\nline\""}},`+
		`{"name":"call_mcp_tool","args":{"ServerName":"\"tracker\"","ToolName":"\"get_issue\"","Arguments":"{\"id\":\"EX-1\"}"}},`+
		`{"name":"update_steps","args":{"steps":"[{\"status\":\"done\",\"title\":\"Read code\"},{\"status\":\"in_progress\",\"title\":\"Fix it\"}]"}}]}`) +
		line(`{"step_index":6,"source":"MODEL","type":"GENERIC","status":"DONE","content":"Created At: 2026-11-18T15:43:36Z\nShowing lines 10-19 of 40\n10: x"}`) +
		line(`{"step_index":5,"source":"MODEL","type":"GENERIC","status":"DONE","content":"Created At: 2026-11-18T15:43:36Z\nCompleted At: 2026-11-18T15:43:37Z\nCommand exited with code 2.\n\nCommand output:\r\nno such file\r\n"}`) +
		line(`{"step_index":7,"source":"MODEL","type":"GENERIC","status":"ERROR","error":"target not found"}`)
	entries := ParseAntigravityContent(content)
	byUse := map[string][]string{}
	calls := map[string]string{}
	var tasks []string
	for _, e := range entries {
		switch e.String("type") {
		case "tool-call":
			calls[e.String("toolName")] = e.String("toolUseId")
			byUse[e.String("toolUseId")] = append(byUse[e.String("toolUseId")], e.String("summary"))
		case "tool-result":
			byUse[e.String("toolUseId")] = append(byUse[e.String("toolUseId")], e.String("text"))
		case "task-progress":
			tasks = append(tasks, e.String("subject")+"="+e.String("status"))
		case "assistant-message":
			if e.String("markdown") != "" {
				t.Fatal("tool step got an answer", e)
			}
		}
	}
	want := map[string]string{"Bash": "agy-5", "Read": "agy-6", "Edit": "agy-7", "mcp__tracker__get_issue": "agy-8"}
	if !reflect.DeepEqual(calls, want) {
		t.Fatal(calls)
	}
	if got := byUse["agy-5"]; len(got) != 2 || got[0] != "$ ls -la" || got[1] != "no such file\n" {
		t.Fatalf("%q", got)
	}
	if got := byUse["agy-6"]; len(got) != 2 || got[0] != "Read /srv/example/a.go" || got[1] != "Showing lines 10-19 of 40\n10: x" {
		t.Fatalf("%q", got)
	}
	if got := byUse["agy-7"]; len(got) != 2 || got[0] != "Update /srv/example/a.go (+2, -1)" || got[1] != "target not found" {
		t.Fatalf("%q", got)
	}
	if !reflect.DeepEqual(tasks, []string{"Read code=completed", "Fix it=in_progress"}) {
		t.Fatal(tasks)
	}
	for _, e := range entries {
		switch e.String("toolUseId") {
		case "agy-5":
			if e.String("type") == "tool-call" {
				call, _ := e.Get("call")
				if c, _ := call.(interface{ String(string) string }); c == nil || c.String("description") != "List files" {
					t.Fatal("command lost its description", e)
				}
			} else if v, _ := e.Get("exitCode"); v != float64(2) || !truthyResult(e, "isError") {
				t.Fatal("exit code not carried", e)
			}
		case "agy-6":
			if e.String("type") == "tool-result" && truthyResult(e, "isError") {
				t.Fatal("read failed", e)
			}
		case "agy-7":
			if e.String("type") == "tool-result" && !truthyResult(e, "isError") {
				t.Fatal("native ERROR not a failure", e)
			}
		}
	}
}

func truthyResult(e interface{ Get(string) (any, bool) }, k string) bool {
	v, _ := e.Get(k)
	return v == true
}

func TestAntigravityMultiEditSearchSubagentAndLinks(t *testing.T) {
	line := func(s string) string { return s + "\n" }
	content := line(`{"step_index":1,"source":"MODEL","type":"PLANNER_RESPONSE","status":"DONE","tool_calls":[`+
		`{"name":"edit_file","args":{"Path":"\"/srv/a.go\"","Edits":"[{\"Target\":\"a\",\"Replacement\":\"a1\\na2\"},{\"Target\":\"b\",\"Replacement\":\"b1\"}]" }},`+
		`{"name":"search_web","args":{"query":"\"go 1.25\"","domain":"\"go.dev\""}},`+
		`{"name":"invoke_subagent","args":{"TypeName":"\"research\"","Role":"\"Code Reviewer\"","Prompt":"\"check diff\"","Model":"\"flash\""}},`+
		`{"name":"run_command","args":{"CommandLine":"\"git push\""}}]}`) +
		line(`{"step_index":5,"source":"MODEL","type":"GENERIC","status":"DONE","content":"Created At: 2026-12-02T17:00:00Z\nCommand exited with code 0.\n\nCommand output:\nhttps://git.example.com/acme/app/-/merge_requests/42"}`)
	entries := ParseAntigravityContent(content)
	if len(entries) != 5 {
		t.Fatalf("entries: %d", len(entries))
	}
	if entries[0].String("toolName") != "Edit" || entries[0].String("summary") != "Update /srv/a.go (+3, -2)" {
		t.Fatalf("multi-edit summary = %q", entries[0].String("summary"))
	}
	if entries[1].String("toolName") != "WebSearch" || entries[1].String("summary") != "WebSearch go 1.25" {
		t.Fatalf("search_web = %q %q", entries[1].String("toolName"), entries[1].String("summary"))
	}
	if entries[2].String("toolName") != "Agent" {
		t.Fatalf("invoke_subagent tool = %q", entries[2].String("toolName"))
	}
	if ag, _ := entries[2].Get("agent"); ag == nil {
		t.Fatal("invoke_subagent missing agent metadata")
	}
	if links, _ := entries[4].Get("links"); !reflect.DeepEqual(links, []any{"https://git.example.com/acme/app/-/merge_requests/42"}) {
		t.Fatalf("result links = %#v", links)
	}
}
