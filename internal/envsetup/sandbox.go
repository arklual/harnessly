package envsetup

import (
	"errors"
	"os"
	"os/exec"
	"path/filepath"

	"github.com/ly-solutions/harnessly/internal/hubproto"
)

// A sandbox run does the whole list as a person with an empty home would: the real home is hidden under a folder of the
// sandbox (bubblewrap binds a temporary folder over it), /tmp is empty, the process tree is its own. The rest of the
// machine is the machine, so what a script writes outside the home and /tmp (a package it installs) is the machine's;
// a sandbox is for trying a list, not a guarantee against a hostile one. No bubblewrap, no run: there is no fallback to
// running the list unsandboxed.

const noBwrap = "нет bubblewrap: поставьте пакет bubblewrap"

// prepareSandbox checks that bubblewrap works and makes the folder that stands for the home. False: the run has ended
// in an error.
func (ex *execution) prepareSandbox() bool {
	// The probe is the one program that runs outside the wall.
	exit, err := ex.r.exec(ex.ctx, Cmd{Name: "bwrap", Args: []string{"--dev-bind", "/", "/", "true"}, Env: ex.baseEnv(), Timeout: loginTimeout})
	if err != nil || exit != 0 {
		msg := noBwrap
		if err != nil && !errors.Is(err, exec.ErrNotFound) {
			msg += " (" + err.Error() + ")"
		} else if err == nil {
			msg += " (bwrap не запускается: проверьте, что пользовательские пространства имён разрешены)"
		}
		ex.sandboxFailed(msg)
		return false
	}
	ex.tmpHome = filepath.Join(ex.r.LinkDir, "environment", "sandbox", ex.run.RunID)
	if err := os.MkdirAll(ex.tmpHome, 0o700); err != nil {
		ex.sandboxFailed("песочница не создана: " + err.Error())
		return false
	}
	return true
}

// sandboxFailed ends the run before its first step with a step of its own that says why.
func (ex *execution) sandboxFailed(msg string) {
	steps := []hubproto.EnvStep{{ItemID: "sandbox", Kind: hubproto.EnvKindScript, Name: "Песочница", Status: hubproto.EnvError, Message: msg}}
	for _, s := range ex.run.Steps {
		s.Status, s.Message = hubproto.EnvPending, "ждёт песочницу"
		steps = append(steps, s)
	}
	ex.run.Steps = steps
}

func (ex *execution) removeSandbox() {
	if ex.tmpHome != "" {
		if err := os.RemoveAll(ex.tmpHome); err != nil {
			ex.r.logf("warn", "envsetup: sandbox not removed", "dir", ex.tmpHome, "error", err.Error())
		}
	}
}

// wrap runs c inside bubblewrap.
func (ex *execution) wrap(c Cmd) Cmd {
	args := []string{"--die-with-parent", "--unshare-pid", "--dev-bind", "/", "/", "--tmpfs", "/tmp", "--bind", ex.tmpHome, ex.r.Home}
	if c.Bind != "" {
		args = append(args, "--bind", c.Bind, c.Bind)
	}
	if c.Dir != "" {
		args = append(args, "--chdir", c.Dir)
	}
	args = append(args, "--", c.Name)
	args = append(args, c.Args...)
	c.Name, c.Args, c.Dir, c.Bind = "bwrap", args, "", ""
	return c
}
