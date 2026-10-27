package main

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/ly-solutions/harnessly/internal/gate"
	"github.com/ly-solutions/harnessly/internal/notifybots"
)

const notifyToken = "123456789:AAH-abcdefghijklmnopqrstuvwxyz0123456"

// fakeBotAPI is getMe and sendMessage of one bot.
func fakeBotAPI(t *testing.T) *[]map[string]any {
	t.Helper()
	var sent []map[string]any
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body map[string]any
		raw, _ := io.ReadAll(r.Body)
		_ = json.Unmarshal(raw, &body)
		switch r.URL.Path {
		case "/bot" + notifyToken + "/getMe":
			_, _ = w.Write([]byte(`{"ok":true,"result":{"id":4242,"is_bot":true,"first_name":"Ping","username":"ping_bot"}}`))
		case "/bot" + notifyToken + "/sendMessage":
			sent = append(sent, body)
			_, _ = w.Write([]byte(`{"ok":true,"result":{"message_id":1}}`))
		default:
			w.WriteHeader(401)
			_, _ = w.Write([]byte(`{"ok":false,"error_code":401,"description":"Unauthorized"}`))
		}
	}))
	t.Cleanup(srv.Close)
	t.Setenv("RUNTIME_TELEGRAM_API_URL", srv.URL)
	return &sent
}

func notifyRig(t *testing.T) (func(method, path, body string, h map[string]string) (int, string), string) {
	t.Helper()
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "cli-token"), []byte("tok"), 0o600); err != nil {
		t.Fatal(err)
	}
	d := deps{DataDir: dir, CLI: &gate.CLIToken{DataDir: dir, Headers: []string{"x-cli-token"}},
		SessionOK: func(r *http.Request) bool { return r.Header.Get("X-Test-Session") == "yes" }}
	routes := notifyBotRoutes(d)
	return func(method, path, body string, h map[string]string) (int, string) {
		req := httptest.NewRequest(method, path, bytes.NewBufferString(body))
		for k, v := range h {
			req.Header.Set(k, v)
		}
		w := httptest.NewRecorder()
		for _, rt := range routes {
			if rt.Match(req) {
				rt.Handler.ServeHTTP(w, req)
				return w.Code, w.Body.String()
			}
		}
		t.Fatalf("no route for %s", path)
		return 0, ""
	}, dir
}

func TestNotifyBotRoutes(t *testing.T) {
	sent := fakeBotAPI(t)
	call, dir := notifyRig(t)
	session := map[string]string{"X-Test-Session": "yes"}
	cli := map[string]string{"x-cli-token": "tok"}

	// Each caller by its own door: the page by its session, an agent by the cli-token.
	if code, _ := call("GET", "/agents/api/platform/notify-bots", "", cli); code != http.StatusUnauthorized {
		t.Fatalf("the cli-token is not a person: %d", code)
	}
	if code, _ := call("GET", "/api/cli/notify/bots", "", session); code != http.StatusForbidden {
		t.Fatalf("a page session is not an agent: %d", code)
	}
	if code, _ := call("POST", "/api/cli/notify/send", `{"bot":"x","text":"y"}`, nil); code != http.StatusForbidden {
		t.Fatalf("send without a token: %d", code)
	}

	code, body := call("POST", "/agents/api/platform/notify-bots", `{"token":"123456789:BBH-abcdefghijklmnopqrstuvwxyz0123456"}`, session)
	if code != http.StatusBadRequest || !strings.Contains(body, `"error":"invalid-token"`) || strings.Contains(body, "BBH-") {
		t.Fatalf("a token Telegram does not know: %d %s", code, body)
	}
	code, body = call("POST", "/agents/api/platform/notify-bots", `{"token":"`+notifyToken+`","instruction":"когда закончил"}`, session)
	var added struct{ Bot notifybots.View }
	_ = json.Unmarshal([]byte(body), &added)
	if code != http.StatusOK || added.Bot.Username != "ping_bot" || !added.Bot.TokenSet || strings.Contains(body, "abcdefghij") {
		t.Fatalf("add: %d %s", code, body)
	}
	id := added.Bot.ID

	code, body = call("GET", "/agents/api/platform/notify-bots", "", session)
	if code != http.StatusOK || !strings.Contains(body, `"username":"ping_bot"`) || strings.Contains(body, "abcdefghij") {
		t.Fatalf("list: %d %s", code, body)
	}
	if code, body := call("POST", "/api/cli/notify/send", `{"bot":"ping","text":"hi"}`, cli); code != http.StatusBadRequest || !strings.Contains(body, "not-bound") {
		t.Fatalf("no chat yet: %d %s", code, body)
	}
	code, body = call("POST", "/agents/api/platform/notify-bots/"+id+"/bind", "", session)
	if code != http.StatusOK || !strings.Contains(body, `"link":"https://t.me/ping_bot?start=`) {
		t.Fatalf("bind: %d %s", code, body)
	}
	if code, body := call("DELETE", "/agents/api/platform/notify-bots/"+id+"/bind", "", session); code != http.StatusOK || !strings.Contains(body, `"binding":null`) {
		t.Fatalf("stop binding: %d %s", code, body)
	}

	// A chat as a binding leaves it.
	if _, err := notifybots.Open(dir).Update(id, func(b *notifybots.Bot) error {
		b.Chat = &notifybots.Chat{ID: 77, Title: "Сергей", Type: "private"}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	code, body = call("GET", "/api/cli/notify/bots", "", cli)
	if code != http.StatusOK || !strings.Contains(body, `"chat":"Сергей"`) || !strings.Contains(body, `"bound":true`) || strings.Contains(body, "abcdefghij") ||
		strings.Contains(body, "77") {
		t.Fatalf("agents' list: %d %s", code, body)
	}
	if code, body := call("POST", "/api/cli/notify/send", `{"bot":"ping","text":"**done**","silent":true}`, cli); code != http.StatusOK || !strings.Contains(body, `"messages":1`) {
		t.Fatalf("send: %d %s", code, body)
	}
	if code, body := call("POST", "/agents/api/platform/notify-bots/"+id+"/test", "", session); code != http.StatusOK {
		t.Fatalf("test: %d %s", code, body)
	}
	if len(*sent) != 2 || (*sent)[0]["text"] != "<b>done</b>" || (*sent)[0]["disable_notification"] != true {
		t.Fatalf("sent: %v", *sent)
	}
	if code, body := call("PUT", "/agents/api/platform/notify-bots/"+id, `{"name":"Алерты"}`, session); code != http.StatusOK || !strings.Contains(body, `"name":"Алерты"`) {
		t.Fatalf("rename: %d %s", code, body)
	}
	if code, _ := call("DELETE", "/agents/api/platform/notify-bots/"+id, "", session); code != http.StatusOK {
		t.Fatalf("remove: %d", code)
	}
	if code, _ := call("DELETE", "/agents/api/platform/notify-bots/"+id, "", session); code != http.StatusNotFound {
		t.Fatalf("remove twice: %d", code)
	}
	raw, _ := os.ReadFile(filepath.Join(dir, "v2", notifybots.File))
	if strings.Contains(string(raw), "abcdefghij") {
		t.Fatalf("the removed bot's token stays on disk: %s", raw)
	}
}

func TestWithNotifyBotsPrompt(t *testing.T) {
	dir := t.TempDir()
	store := &notifybots.Store{Path: filepath.Join(dir, "v2", notifybots.File)}
	base := filepath.Join(dir, "workspaces", "ws", "claude-prompt.md")
	if err := os.MkdirAll(filepath.Dir(base), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(base, []byte("# harnessly workspace\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	prompt := withNotifyBots(store, filepath.Join(dir, "launch-prompts"), func(string) string { return base })
	if got := prompt("ws"); got != base {
		t.Fatalf("no bots: the workspace's own file, got %s", got)
	}
	if err := store.Add(notifybots.Bot{ID: "nb_1", Name: "Алерты", Token: notifyToken, Instruction: "когда закончил",
		Chat: &notifybots.Chat{ID: 1, Title: "Сергей"}}); err != nil {
		t.Fatal(err)
	}
	got := prompt("ws")
	raw, err := os.ReadFile(got)
	if err != nil || got == base {
		t.Fatalf("a file of its own: %s %v", got, err)
	}
	text := string(raw)
	if !strings.HasPrefix(text, "# harnessly workspace\n\n## Telegram notifications") || !strings.Contains(text, "**Алерты** (→ Сергей): когда закончил") ||
		strings.Contains(text, "AAH-") {
		t.Fatalf("prompt:\n%s", text)
	}
	if again := prompt("ws"); again != got {
		t.Fatalf("the same bots, the same file: %s %s", again, got)
	}
}
