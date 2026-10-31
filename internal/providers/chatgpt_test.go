package providers

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"testing"
	"time"

	"github.com/ly-solutions/harnessly/internal/wire"
)

// The ChatGPT profile's settings point Claude Code at the proxy with the token it ignores, and have no key helper: there
// is no key to read.
func TestTheChatGPTSettingsGoToTheProxyWithoutAKey(t *testing.T) {
	s := newStore(t)
	hooks := filepath.Join(t.TempDir(), "hooks.json")
	if err := os.WriteFile(hooks, []byte(`{"hooks":{},"env":{"KEEP":"1"}}`), 0o600); err != nil {
		t.Fatal(err)
	}
	path, err := s.SettingsFile("chatgpt", "gpt-6-sol", hooks)
	if err != nil {
		t.Fatal(err)
	}
	raw, _ := os.ReadFile(path)
	var got map[string]any
	if err := json.Unmarshal(raw, &got); err != nil {
		t.Fatal(err)
	}
	if _, ok := got["apiKeyHelper"]; ok {
		t.Fatalf("a key helper with no key: %s", raw)
	}
	env, _ := got["env"].(map[string]any)
	for k, want := range map[string]string{
		"ANTHROPIC_BASE_URL":                        "http://127.0.0.1:18765",
		"ANTHROPIC_AUTH_TOKEN":                      "unused",
		"ANTHROPIC_API_KEY":                         "",
		"ANTHROPIC_MODEL":                           "gpt-6-sol",
		"ANTHROPIC_DEFAULT_HAIKU_MODEL":             "gpt-6-luna",
		"ANTHROPIC_SMALL_FAST_MODEL":                "gpt-6-luna",
		"CLAUDE_CODE_MAX_CONTEXT_TOKENS":            "272000",
		"CLAUDE_CODE_AUTO_COMPACT_WINDOW":           "272000",
		"CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC":  "1",
		"CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK": "1",
		"CLAUDE_CODE_OAUTH_TOKEN":                   OAuthStub,
		"KEEP":                                      "1",
	} {
		if v, ok := env[k]; !ok || v != want {
			t.Errorf("env %s = %v (present %v), want %q", k, v, ok, want)
		}
	}
	// The proxy holds the sign-in: a key is refused, not saved where nothing reads it.
	if _, err := s.Set("chatgpt", fakeKey); !errors.Is(err, wire.ErrProfileNoKey) {
		t.Fatalf("a key for chatgpt: %v", err)
	}
}

func fakeJWT(claims string) string {
	enc := base64.RawURLEncoding.EncodeToString
	return enc([]byte(`{"alg":"none"}`)) + "." + enc([]byte(claims)) + ".sig"
}

func TestTheChatGPTSignInIsReadFromTheProxysFile(t *testing.T) {
	dir := t.TempDir()
	file := filepath.Join(dir, "codex", "auth.json")
	now := time.UnixMilli(1_800_000_000_000)
	l := &ChatGPTLogin{Path: file, Now: func() time.Time { return now }}
	if _, ok := l.Account(); ok {
		t.Fatal("signed in without a file")
	}
	if _, err := l.Token(context.Background()); !errors.Is(err, ErrNoLogin) {
		t.Fatalf("token without a sign-in: %v", err)
	}
	write := func(v any) {
		_ = os.MkdirAll(filepath.Dir(file), 0o700)
		raw, _ := json.Marshal(v)
		if err := os.WriteFile(file, raw, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	access := fakeJWT(`{"https://api.openai.com/profile":{"email":"me@example.com"}}`)
	// An access token that ran out is still a sign-in while the proxy has the refresh token to renew it.
	write(map[string]any{"access": access, "refresh": "r", "expires": now.UnixMilli() - 1})
	if who, ok := l.Account(); !ok || who != "me@example.com" {
		t.Fatalf("account %q %v", who, ok)
	}
	if tok, err := l.Token(context.Background()); err != nil || tok != ProxyToken {
		t.Fatalf("token %q %v", tok, err)
	}
	write(map[string]any{"access": access, "refresh": "", "expires": now.UnixMilli() - 1})
	if _, ok := l.Account(); ok {
		t.Fatal("a sign-in that can no longer be renewed")
	}
	write(map[string]any{"access": "opaque", "refresh": "r", "expires": 0})
	if who, ok := l.Account(); !ok || who != "" {
		t.Fatalf("a token that names no one: %q %v", who, ok)
	}

	env := map[string]string{}
	getenv := func(k string) string { return env[k] }
	if got := ChatGPTAuthFile("/home/me", getenv); got != "/home/me/.config/claude-code-proxy/codex/auth.json" {
		t.Errorf("default %s", got)
	}
	env["XDG_CONFIG_HOME"] = "/x"
	if got := ChatGPTAuthFile("/home/me", getenv); got != "/x/claude-code-proxy/codex/auth.json" {
		t.Errorf("xdg %s", got)
	}
	env["CCP_CONFIG_DIR"] = "/c"
	if got := ChatGPTAuthFile("/home/me", getenv); got != "/c/codex/auth.json" {
		t.Errorf("override %s", got)
	}
}

func TestFindProxyLooksOnPathThenInLocalBin(t *testing.T) {
	home, onPath := t.TempDir(), t.TempDir()
	if _, err := FindProxy(onPath, home); !errors.Is(err, ErrProxyMissing) {
		t.Fatalf("absent: %v", err)
	}
	local := filepath.Join(home, ".local", "bin", ProxyName)
	_ = os.MkdirAll(filepath.Dir(local), 0o700)
	if err := os.WriteFile(local, []byte("#!/bin/sh\n"), 0o700); err != nil {
		t.Fatal(err)
	}
	if got, err := FindProxy(onPath, home); err != nil || got != local {
		t.Fatalf("local bin: %s %v", got, err)
	}
	first := filepath.Join(onPath, ProxyName)
	if err := os.WriteFile(first, []byte("#!/bin/sh\n"), 0o700); err != nil {
		t.Fatal(err)
	}
	if got, err := FindProxy(onPath, home); err != nil || got != first {
		t.Fatalf("path first: %s %v", got, err)
	}
}

func freeAddr(t *testing.T) string {
	t.Helper()
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	addr := l.Addr().String()
	_ = l.Close()
	return addr
}

func TestTheProxyIsReusedStartedOrMissing(t *testing.T) {
	// One that listens already is used as it is: nothing is started.
	busy, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer busy.Close()
	started := false
	reuse := &Proxy{Addr: busy.Addr().String(), Bin: func() (string, error) { started = true; return "", errors.New("asked") }}
	if err := reuse.Ensure(context.Background()); err != nil || started {
		t.Fatalf("reuse: %v, started %v", err, started)
	}

	// Not installed: said so.
	missing := &Proxy{Addr: freeAddr(t), Bin: func() (string, error) { return "", ErrProxyMissing }}
	if err := missing.Ensure(context.Background()); !errors.Is(err, ErrProxyMissing) || missing.Installed() {
		t.Fatalf("missing: %v", err)
	}

	// Started with `serve --no-monitor --port`, with the environment it is given, and waited for. The fake proxy is a
	// small Python listener: no account, no network.
	py, err := exec.LookPath("python3")
	if err != nil {
		t.Skip("no python3 for a fake proxy")
	}
	dir := t.TempDir()
	bin := filepath.Join(dir, ProxyName)
	script := "#!/bin/sh\necho \"$@\" > \"$OUT/argv\"\necho $$ > \"$OUT/pid\"\nexec " + py + ` -c 'import socket,sys,time
s=socket.socket(); s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1); s.bind(("127.0.0.1", int(sys.argv[1]))); s.listen(4)
time.sleep(30)' "$4"` + "\n"
	if err := os.WriteFile(bin, []byte(script), 0o700); err != nil {
		t.Fatal(err)
	}
	addr := freeAddr(t)
	_, port, _ := net.SplitHostPort(addr)
	p := &Proxy{Addr: addr, Bin: func() (string, error) { return bin, nil }, Env: func() []string { return []string{"OUT=" + dir, "PATH=/usr/bin:/bin"} },
		Log: filepath.Join(dir, "log", "proxy.log")}
	if err := p.Ensure(context.Background()); err != nil {
		t.Fatal(err)
	}
	// It outlives whoever started it; the test ends it.
	t.Cleanup(func() {
		if raw, err := os.ReadFile(filepath.Join(dir, "pid")); err == nil {
			if pid, err := strconv.Atoi(strings.TrimSpace(string(raw))); err == nil {
				_ = syscall.Kill(pid, syscall.SIGKILL)
			}
		}
	})
	if raw, _ := os.ReadFile(filepath.Join(dir, "argv")); strings.TrimSpace(string(raw)) != "serve --no-monitor --port "+port {
		t.Fatalf("argv %q", raw)
	}
	c, err := net.Dial("tcp", addr)
	if err != nil {
		t.Fatalf("not listening: %v", err)
	}
	_ = c.Close()

	// A program that ends at once is no proxy.
	quits := filepath.Join(dir, "quits")
	_ = os.WriteFile(quits, []byte("#!/bin/sh\nexit 3\n"), 0o700)
	bad := &Proxy{Addr: freeAddr(t), Bin: func() (string, error) { return quits, nil }, Env: func() []string { return nil }}
	if err := bad.Ensure(context.Background()); err == nil {
		t.Fatal("a proxy that stopped started")
	}
}
