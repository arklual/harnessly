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
	"strings"
	"sync"
	"syscall"
	"time"
)

// The ChatGPT profile runs Claude Code on the models of a ChatGPT Plus or Pro subscription through claude-code-proxy
// (github.com/raine/claude-code-proxy), an Anthropic-compatible server on the loopback that holds the person's sign-in
// of ChatGPT and renews it. The runtime starts the proxy when a chat or a test needs it and reads whether it is signed
// in; the sign-in itself is the proxy's own (`codex auth device`, driven by loginflow).

// ProxyAddr is where the proxy listens: its default port, on the loopback.
const ProxyAddr = "127.0.0.1:18765"

// ProxyName is the proxy's program.
const ProxyName = "claude-code-proxy"

// ErrProxyMissing: claude-code-proxy is not installed on the machine.
var ErrProxyMissing = errors.New("providers: claude-code-proxy is not installed")

// Limits of the proxy (variables so that a test can shorten them).
var (
	// ProxyStartTimeout is how long a started proxy has to listen.
	ProxyStartTimeout = 15 * time.Second
	// proxyDial bounds one look at the port.
	proxyDial = 300 * time.Millisecond
)

// FindProxy is the proxy's program: the first on path (the person's login-shell PATH), else ~/.local/bin's, where its
// installer puts it.
func FindProxy(path, home string) (string, error) {
	dirs := filepath.SplitList(path)
	if home != "" {
		dirs = append(dirs, filepath.Join(home, ".local", "bin"))
	}
	for _, dir := range dirs {
		if dir == "" {
			continue
		}
		bin := filepath.Join(dir, ProxyName)
		if st, err := os.Stat(bin); err == nil && !st.IsDir() && st.Mode()&0o111 != 0 {
			return bin, nil
		}
	}
	return "", ErrProxyMissing
}

// Proxy keeps claude-code-proxy listening for the Proxied presets. A proxy that already listens at Addr (started by an
// earlier runtime, or by the person) is used as it is. One the runtime starts runs in a session of its own and is left
// running when the runtime stops: the chats on it live in terminals that outlast the runtime.
type Proxy struct {
	// Addr is where it listens; "" is ProxyAddr.
	Addr string
	// Bin finds the program; ErrProxyMissing when it is not installed.
	Bin func() (string, error)
	// Env is the environment it starts with, built by the caller from the person's own (HOME, PATH, proxies…), so none
	// of the runtime's tokens reach it.
	Env func() []string
	// Log is the file its output is appended to; "" drops it.
	Log string

	mu sync.Mutex
}

func (p *Proxy) addr() string {
	if p.Addr != "" {
		return p.Addr
	}
	return ProxyAddr
}

// Installed says whether the program is on the machine.
func (p *Proxy) Installed() bool {
	_, err := p.Bin()
	return err == nil
}

func (p *Proxy) listening() bool {
	c, err := net.DialTimeout("tcp", p.addr(), proxyDial)
	if err != nil {
		return false
	}
	_ = c.Close()
	return true
}

// Ensure has the proxy listening: it starts it when nothing listens at Addr and waits until it does.
func (p *Proxy) Ensure(ctx context.Context) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.listening() {
		return nil
	}
	bin, err := p.Bin()
	if err != nil {
		return ErrProxyMissing
	}
	_, port, err := net.SplitHostPort(p.addr())
	if err != nil {
		return err
	}
	cmd := exec.Command(bin, "serve", "--no-monitor", "--port", port)
	cmd.Env = p.Env()
	cmd.SysProcAttr = &syscall.SysProcAttr{Setsid: true}
	if p.Log != "" {
		if err := os.MkdirAll(filepath.Dir(p.Log), 0o700); err != nil {
			return err
		}
		f, err := os.OpenFile(p.Log, os.O_WRONLY|os.O_CREATE|os.O_APPEND, 0o600)
		if err != nil {
			return err
		}
		defer f.Close()
		cmd.Stdout, cmd.Stderr = f, f
	}
	if err := cmd.Start(); err != nil {
		return err
	}
	exited := make(chan error, 1)
	// The wait reaps it whenever it ends, now or long after the runtime asked.
	go func() { exited <- cmd.Wait() }()
	deadline := time.NewTimer(ProxyStartTimeout)
	defer deadline.Stop()
	tick := time.NewTicker(100 * time.Millisecond)
	defer tick.Stop()
	for {
		select {
		case err := <-exited:
			return errors.Join(errors.New("providers: claude-code-proxy stopped as it started"), err)
		case <-deadline.C:
			_ = cmd.Process.Kill()
			return errors.New("providers: claude-code-proxy did not start listening")
		case <-ctx.Done():
			_ = cmd.Process.Kill()
			return ctx.Err()
		case <-tick.C:
			if p.listening() {
				return nil
			}
		}
	}
}

// ChatGPTAuthFile is where the proxy keeps its ChatGPT sign-in for a user's home: <config>/codex/auth.json, the config
// folder being $CCP_CONFIG_DIR, else $XDG_CONFIG_HOME/claude-code-proxy, else ~/.config/claude-code-proxy. (On macOS
// the proxy keeps it in the Keychain unless CCP_CONFIG_DIR is set, and the file is not there.)
func ChatGPTAuthFile(home string, getenv func(string) string) string {
	if dir := getenv("CCP_CONFIG_DIR"); dir != "" {
		return filepath.Join(dir, "codex", "auth.json")
	}
	base := getenv("XDG_CONFIG_HOME")
	if base == "" {
		base = filepath.Join(home, ".config")
	}
	return filepath.Join(base, ProxyName, "codex", "auth.json")
}

// ChatGPTLogin is the proxy's sign-in of a ChatGPT account. The runtime reads the file and never writes it: the proxy
// renews the token itself, so a sign-in with a refresh token stays usable after its access token runs out. The token
// a chat sends is ProxyToken; the proxy puts the real one on the request.
type ChatGPTLogin struct {
	// Path is the proxy's codex/auth.json (ChatGPTAuthFile).
	Path string
	// Now is the clock; nil is time.Now.
	Now func() time.Time
}

type chatgptAuth struct {
	Access  string `json:"access"`
	Refresh string `json:"refresh"`
	// Expires is when the access token runs out, in Unix milliseconds.
	Expires int64 `json:"expires"`
}

func (c *ChatGPTLogin) now() time.Time {
	if c.Now != nil {
		return c.Now()
	}
	return time.Now()
}

func (c *ChatGPTLogin) Account() (string, bool) {
	raw, err := os.ReadFile(c.Path)
	if err != nil {
		return "", false
	}
	var a chatgptAuth
	if json.Unmarshal(raw, &a) != nil || a.Access == "" {
		return "", false
	}
	if a.Refresh == "" && a.Expires <= c.now().UnixMilli() {
		return "", false
	}
	return emailOf(a.Access), true
}

func (c *ChatGPTLogin) Token(context.Context) (string, error) {
	if _, ok := c.Account(); !ok {
		return "", ErrNoLogin
	}
	return ProxyToken, nil
}

// emailOf is the email an OpenAI access token names (its profile claim); "" when it names none. The token is only
// read, not verified: it says whom the sign-in is of to the person, and authorises nothing here.
func emailOf(token string) string {
	parts := strings.Split(token, ".")
	if len(parts) != 3 {
		return ""
	}
	raw, err := base64.RawURLEncoding.DecodeString(strings.TrimRight(parts[1], "="))
	if err != nil {
		return ""
	}
	var claims struct {
		Email   string `json:"email"`
		Profile struct {
			Email string `json:"email"`
		} `json:"https://api.openai.com/profile"`
	}
	if json.Unmarshal(raw, &claims) != nil {
		return ""
	}
	if claims.Profile.Email != "" {
		return claims.Profile.Email
	}
	return claims.Email
}
