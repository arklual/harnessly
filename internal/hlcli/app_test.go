package hlcli

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestAppGuardHook(t *testing.T) {
	var got map[string]any
	answer := `{"decision":"deny","reason":"The app Ревью does not allow this tool (Bash(git push*))."}`
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/cli/apps/guard" {
			http.NotFound(w, r)
			return
		}
		_ = json.NewDecoder(r.Body).Decode(&got)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(answer))
	}))
	t.Cleanup(srv.Close)
	env := map[string]string{"HARNESSLY_URL": srv.URL, "HARNESSLY_CLI_TOKEN": "tok", "HARNESSLY_SESSION": "s-1"}
	run := func(stdin string) (int, string) {
		var out bytes.Buffer
		code := Run([]string{"hook", "app-guard"}, Env{Getenv: func(k string) string { return env[k] }, Stdin: strings.NewReader(stdin), Stdout: &out})
		return code, out.String()
	}
	push := `{"tool_name":"Bash","tool_input":{"command":"git push origin"}}`

	code, out := run(push)
	if code != 0 || !strings.Contains(out, `"permissionDecision":"deny"`) || !strings.Contains(out, "Ревью") {
		t.Fatalf("deny: %d %q", code, out)
	}
	if got["session"] != "s-1" || got["tool"] != "Bash" || got["input"].(map[string]any)["command"] != "git push origin" {
		t.Fatalf("the question: %+v", got)
	}
	answer = `{"decision":"confirm","reason":"asks"}`
	if code, out := run(push); code != 0 || !strings.Contains(out, `"permissionDecision":"ask"`) {
		t.Fatalf("confirm: %d %q", code, out)
	}
	for _, a := range []string{`{"decision":"allow"}`, `{"decision":""}`} {
		answer = a
		if code, out := run(push); code != 0 || out != "" {
			t.Fatalf("%s: %d %q", a, code, out)
		}
	}
	if code, out := run("not json"); code != 0 || !strings.Contains(out, `"permissionDecision":"deny"`) {
		t.Fatalf("unreadable call: %d %q", code, out)
	}
	env["HARNESSLY_URL"] = "http://127.0.0.1:1"
	if code, out := run(push); code != 0 || !strings.Contains(out, `"permissionDecision":"deny"`) {
		t.Fatalf("a dead runtime refuses: %d %q", code, out)
	}
}
