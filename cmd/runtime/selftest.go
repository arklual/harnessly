package main

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"net/http"
	"strings"
	"time"

	"github.com/ly-solutions/harnessly/internal/agent"
	"github.com/ly-solutions/harnessly/internal/gate"
	"github.com/ly-solutions/harnessly/internal/tmux"
)

// The self-test (HRN-794): what an agent's tab needs from this machine, tried on the machine itself, in a throwaway pane
// started exactly as a tab's pane is. Tests on stand-ins cannot see the machine: HRN-777 (tmux answered `nice` for a
// bare shell, and a restored agent was never resumed) lived only in one machine's process namespaces.
//
//	pane_shell    a new pane is seen as its bare shell (what tells a tab without its agent, and resumes one)
//	pane_program  a program typed into it is seen in the foreground, and the shell again after Ctrl-C (what tells a
//	              running agent, and keeps text from reaching a bare shell)
//	pane_keys     keys sent to a program in the pane reach it and its answer is read back from the screen (how a
//	              choice of a question and a message reach the agent)
//
// It runs once a while after the runtime starts (a new version on the machine), on `harnessly selftest`, and with the
// machine checks of Settings.

const (
	selftestShellWait = 15 * time.Second // a login shell on a loaded machine
	selftestStepWait  = 8 * time.Second
	selftestPoll      = 200 * time.Millisecond
	selftestAfterBoot = 45 * time.Second
)

// selftestPanes is what the self-test asks of tmux; *tmux.Tmux is one, a test brings its own.
type selftestPanes interface {
	Names() tmux.Names
	CreateSession(name string, cols, rows int, cwd string) error
	KillSession(name string)
	Display(name, format string) (string, bool)
	PaneCurrentCommand(name string) string
	SendKeys(name, line string) error
	SendRawKeys(name, keys string) error
	Capture(name string) (string, bool)
}

type selftest struct {
	panes selftestPanes
	sleep func(time.Duration)
	now   func() time.Time
}

func newSelftest(t *tmux.Tmux) selftest {
	return selftest{panes: t, sleep: time.Sleep, now: time.Now}
}

// waitFor polls cond until it holds or the wait is over; false when it never held (or ctx ended).
func (s selftest) waitFor(ctx context.Context, wait time.Duration, cond func() bool) bool {
	until := s.now().Add(wait)
	for {
		if cond() {
			return true
		}
		if ctx.Err() != nil || !s.now().Before(until) {
			return false
		}
		s.sleep(selftestPoll)
	}
}

func selftestName(prefix string) string {
	var b [4]byte
	_, _ = rand.Read(b[:])
	return prefix + "selftest-" + hex.EncodeToString(b[:])
}

// run tries the three steps in one throwaway pane; a step that cannot start because the one before failed says so.
func (s selftest) run(ctx context.Context) []machineCheck {
	shell := machineCheck{ID: "pane_shell", Title: "Терминал вкладки: пустая оболочка видна"}
	program := machineCheck{ID: "pane_program", Title: "Терминал вкладки: запущенная программа видна"}
	keys := machineCheck{ID: "pane_keys", Title: "Терминал вкладки: ввод доходит до программы"}
	skipped := func(c *machineCheck) {
		c.Detail = "не проверено: предыдущий шаг не прошёл"
	}

	name := selftestName(s.panes.Names().Prefix)
	if err := s.panes.CreateSession(name, 80, 24, ""); err != nil {
		shell.Detail = "панель не создалась: " + err.Error()
		skipped(&program)
		skipped(&keys)
		return []machineCheck{shell, program, keys}
	}
	defer s.panes.KillSession(name)

	// 1. The bare shell. What tmux says on its own goes into the detail when it differs: that is HRN-777's sign.
	var seen string
	shell.OK = s.waitFor(ctx, selftestShellWait, func() bool {
		seen = s.panes.PaneCurrentCommand(name)
		return tmux.SafeShells[seen]
	})
	raw, _ := s.panes.Display(name, "#{pane_current_command}")
	switch {
	case !shell.OK && seen == "":
		shell.Detail = "tmux не сказал, что запущено в панели"
	case !shell.OK:
		shell.Detail = "в пустой панели видно «" + seen + "», а не оболочку"
	case raw != seen:
		shell.Detail = "tmux отвечает «" + raw + "», рантайм видит «" + seen + "» по /proc"
	}
	if !shell.OK {
		skipped(&program)
		skipped(&keys)
		return []machineCheck{shell, program, keys}
	}

	// 2. A program in the foreground, then the shell again.
	if err := s.panes.SendKeys(name, "sleep 30"); err != nil {
		program.Detail = "команда не ушла в панель: " + err.Error()
	} else if !s.waitFor(ctx, selftestStepWait, func() bool { seen = s.panes.PaneCurrentCommand(name); return seen == "sleep" }) {
		program.Detail = "вместо sleep видно «" + seen + "»"
	} else if err := s.panes.SendRawKeys(name, "C-c"); err != nil {
		program.Detail = "Ctrl-C не ушёл в панель: " + err.Error()
	} else if !s.waitFor(ctx, selftestStepWait, func() bool { seen = s.panes.PaneCurrentCommand(name); return tmux.SafeShells[seen] }) {
		program.Detail = "после Ctrl-C видно «" + seen + "», а не оболочку"
	} else {
		program.OK = true
	}
	if !program.OK {
		skipped(&keys)
		return []machineCheck{shell, program, keys}
	}

	// 3. A key typed into a program that waits for it, read back from the screen. `read` and `echo` mean the same in
	// sh, bash, zsh and fish.
	const mark = "hs-selftest:"
	if err := s.panes.SendKeys(name, "read hs_answer; echo "+mark+"$hs_answer"); err != nil {
		keys.Detail = "команда не ушла в панель: " + err.Error()
		return []machineCheck{shell, program, keys}
	}
	s.sleep(300 * time.Millisecond)
	var screen string
	if err := s.panes.SendRawKeys(name, "2"); err != nil {
		keys.Detail = "клавиша не ушла в панель: " + err.Error()
	} else if err := s.panes.SendRawKeys(name, "Enter"); err != nil {
		keys.Detail = "Enter не ушёл в панель: " + err.Error()
	} else if !s.waitFor(ctx, selftestStepWait, func() bool {
		screen, _ = s.panes.Capture(name)
		return strings.Contains(screen, mark+"2")
	}) {
		keys.Detail = "ответ программы не появился на экране панели"
	} else {
		keys.OK = true
	}
	return []machineCheck{shell, program, keys}
}

// failed is the checks that did not pass, as one line for a log.
func selftestFailed(checks []machineCheck) string {
	var bad []string
	for _, c := range checks {
		if !c.OK {
			bad = append(bad, c.ID+": "+c.Detail)
		}
	}
	return strings.Join(bad, "; ")
}

// startSelftest runs the self-test once a while after the runtime starts, when the machine has settled, and logs it: a
// failure is an error in the runtime's log, which the machine's alerts read.
func startSelftest(d deps) {
	if d.Tmux == nil {
		return
	}
	go func() {
		time.Sleep(selftestAfterBoot)
		ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
		defer cancel()
		checks := newSelftest(d.Tmux).run(ctx)
		if bad := selftestFailed(checks); bad != "" {
			agent.Log("error", "selftest failed", agent.F{K: "failed", V: bad})
			return
		}
		agent.Log("info", "selftest passed")
	}()
}

// selftestRoutes: GET /api/cli/selftest runs the self-test for `harnessly selftest` → {ok, checks}.
func selftestRoutes(d deps) []gate.Route {
	return []gate.Route{{
		Match: func(r *http.Request) bool { return pathIs(r, "/api/cli/selftest") },
		Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if d.CLI == nil || !d.CLI.OK(r) {
				peerJSON(w, http.StatusForbidden, map[string]string{"error": "Forbidden"})
				return
			}
			if r.Method != http.MethodGet {
				w.Header().Set("Allow", "GET")
				peerJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "Method not allowed"})
				return
			}
			if d.Tmux == nil {
				peerJSON(w, http.StatusServiceUnavailable, map[string]string{"error": "no tmux"})
				return
			}
			ctx, cancel := context.WithTimeout(r.Context(), time.Minute)
			defer cancel()
			checks := newSelftest(d.Tmux).run(ctx)
			peerJSON(w, http.StatusOK, map[string]any{"ok": selftestFailed(checks) == "", "checks": checks})
		}),
	}}
}
