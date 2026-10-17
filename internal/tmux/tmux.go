// Package tmux runs the tmux commands the runtime needs. Sessions live on the runtime's own tmux servers (`-L`), so a
// person's terminal tmux is never touched.
package tmux

import (
	"context"
	"os/exec"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"
)

// Servers and session names. Sessions named with LegacyPrefix may live on either server; the others live on Socket.
type Names struct {
	Socket       string // e.g. the runtime's current server
	LegacySocket string // the server older releases started sessions on
	Prefix       string // sessions of this runtime on Socket
	LegacyPrefix string // sessions that may be on either server
}

const cmdTimeout = 5 * time.Second

// Tmux runs commands against the runtime's servers.
type Tmux struct {
	names Names
	mu    sync.Mutex
	// legacy remembers which server a legacy-named session was last seen on.
	legacy map[string]string
}

func New(n Names) *Tmux { return &Tmux{names: n, legacy: map[string]string{}} }

func run(socket string, args ...string) (string, error) {
	ctx, cancel := context.WithTimeout(context.Background(), cmdTimeout)
	defer cancel()
	out, err := exec.CommandContext(ctx, "tmux", append([]string{"-L", socket}, args...)...).Output()
	return string(out), err
}

func (t *Tmux) hasOn(socket, name string) bool {
	_, err := run(socket, "has-session", "-t", "="+name)
	return err == nil
}

// findLegacy is the server a legacy-named session lives on, probing the last known one first, or "".
func (t *Tmux) findLegacy(name string) string {
	t.mu.Lock()
	known := t.legacy[name]
	t.mu.Unlock()
	order := []string{t.names.LegacySocket, t.names.Socket}
	if known == t.names.Socket {
		order = []string{t.names.Socket, t.names.LegacySocket}
	}
	for _, s := range order {
		if t.hasOn(s, name) {
			t.mu.Lock()
			t.legacy[name] = s
			t.mu.Unlock()
			return s
		}
	}
	t.mu.Lock()
	delete(t.legacy, name)
	t.mu.Unlock()
	return ""
}

// legacyName: a session name that may live on either server.
func (t *Tmux) legacyName(name string) bool {
	return t.names.LegacyPrefix != "" && t.names.LegacySocket != "" && strings.HasPrefix(name, t.names.LegacyPrefix)
}

// HasSession says whether the session exists.
func (t *Tmux) HasSession(name string) bool {
	if t.legacyName(name) {
		return t.findLegacy(name) != ""
	}
	return t.hasOn(t.names.Socket, name)
}

// SocketOf is the server the session is on (for a legacy name not found, the legacy server).
func (t *Tmux) SocketOf(name string) string {
	if !t.legacyName(name) {
		return t.names.Socket
	}
	t.mu.Lock()
	known := t.legacy[name]
	t.mu.Unlock()
	if known != "" {
		return known
	}
	if s := t.findLegacy(name); s != "" {
		return s
	}
	return t.names.LegacySocket
}

// ExitCopyMode leaves copy mode in the session's pane, so typed text reaches the program and not the scrollback.
func (t *Tmux) ExitCopyMode(name string) {
	_, _ = run(t.SocketOf(name), "copy-mode", "-q", "-t", name)
}

// panePID is the pid of the session's first pane, or 0.
func (t *Tmux) panePID(name string) int {
	out, err := run(t.SocketOf(name), "list-panes", "-t", name, "-F", "#{pane_pid}")
	if err != nil {
		return 0
	}
	pid, _ := strconv.Atoi(strings.TrimSpace(strings.SplitN(out, "\n", 2)[0]))
	return pid
}

func (t *Tmux) display(name, format string) string {
	out, err := run(t.SocketOf(name), "display-message", "-p", "-t", name, format)
	if err != nil {
		return ""
	}
	return strings.TrimSpace(out)
}

// PanePID is the pid of the session's active pane (its shell), or 0.
func (t *Tmux) PanePID(name string) int {
	pid, _ := strconv.Atoi(t.display(name, "#{pane_pid}"))
	return pid
}

// PanePath is tmux's idea of the active pane's folder, or "".
func (t *Tmux) PanePath(name string) string { return t.display(name, "#{pane_current_path}") }

// KillSession ends the session: SIGTERM to its pane's process group and kill-session, then SIGKILL if it survives.
func (t *Tmux) KillSession(name string) {
	if !t.HasSession(name) {
		return
	}
	pid := t.panePID(name)
	end := func(sig syscall.Signal, checks int) bool {
		if pid > 0 {
			_ = syscall.Kill(-pid, sig)
		}
		_, _ = run(t.SocketOf(name), "kill-session", "-t", name)
		for i := 0; i < checks; i++ {
			if !t.HasSession(name) {
				return true
			}
			time.Sleep(200 * time.Millisecond)
		}
		return false
	}
	if end(syscall.SIGTERM, 5) {
		return
	}
	end(syscall.SIGKILL, 3)
}
