package typist

import (
	"errors"
	"regexp"
	"time"

	"github.com/ly-solutions/harnessly/internal/screen"
	"github.com/ly-solutions/harnessly/internal/wire"
)

// A slash command that changes the running agent's setting — Claude's /model and /effort — typed into its box under
// the pane lock the caller holds, and counted done once the screen says it was applied.

var (
	// ErrNotAtPrompt: the agent works, asks, or shows no input line, so a command typed now would go to the wrong place.
	ErrNotAtPrompt = errors.New("typist: the agent is not at its prompt")
	// ErrInputOccupied: the box holds text that is not the command's.
	ErrInputOccupied = errors.New("typist: the input box holds other text")
	// ErrCommandDeclined: the agent asked to confirm the change and the confirmation was answered "keep".
	ErrCommandDeclined = errors.New("typist: the agent kept the previous value")
	// ErrCommandNotApplied: the command was typed and the screen never said it took effect.
	ErrCommandNotApplied = errors.New("typist: the agent did not confirm the command")
)

const (
	commandPoll = 75 * time.Millisecond
	// commandLimit is how long a command has to show its effect; commandAfterConfirm more once its confirmation was
	// answered (the agent re-reads the history before it says «Set model to»).
	commandLimit        = 2500 * time.Millisecond
	commandAfterConfirm = 1500 * time.Millisecond
)

// SetModel types «/model id» and waits for «Set model to»; Claude's «Switch model?» question is the person's consent
// already (the page asked), so its focused "Yes" is pressed.
func SetModel(p Pane, c Clock, id string) error {
	return slash(p, c, "/model "+id, screen.CountModelSet)
}

// SetEffort types «/effort level» and waits for «Set effort level to». Ultracode answers «Ultracode on» instead.
func SetEffort(p Pane, c Clock, effort wire.Effort) error {
	if effort == wire.EffortUltracode {
		said := regexp.MustCompile(`Ultracode on\b`)
		return slash(p, c, "/effort ultracode", func(plain string) int { return len(said.FindAllStringIndex(plain, -1)) })
	}
	// The line names the level: an older «Set effort level to high» above (or scrolled off the pane meanwhile) must not
	// be mistaken for, or hide, this one.
	said := regexp.MustCompile(`Set effort level to ` + regexp.QuoteMeta(string(effort)) + `\b`)
	return slash(p, c, "/effort "+string(effort), func(plain string) int { return len(said.FindAllStringIndex(plain, -1)) })
}

// slash types the command and leaves the box clean whatever came of it: a command that did not go through (its Enter
// lost, a question closed) is cleared out of the box, never left for the next message to find.
func slash(p Pane, c Clock, line string, applied func(plain string) int) error {
	err := slashOnce(p, c, line, applied)
	if err != nil && err != ErrNotAtPrompt && err != ErrInputOccupied {
		ClearOwn(p, c, wire.ProviderClaude, line, false)
	}
	return err
}

func slashOnce(p Pane, c Clock, line string, applied func(plain string) int) error {
	before := Look(p, wire.ProviderClaude)
	switch {
	case !before.Readable || !before.InputLine || before.Busy || before.Menu != NoMenu:
		return ErrNotAtPrompt
	case before.Input != "" && HarnessLeftover(before, wire.ProviderClaude):
		// An earlier command of ours left in the box: it goes first.
		if !ClearOwn(p, c, wire.ProviderClaude, before.Box, false) {
			return ErrInputOccupied
		}
		before = Look(p, wire.ProviderClaude)
	case before.Input != "":
		return ErrInputOccupied
	}
	was, kept := applied(before.Plain), screen.CountKept(before.Plain)
	if err := p.TypeLine(line); err != nil {
		return err
	}
	var answered bool
	for waited, limit := time.Duration(0), commandLimit; waited < limit; waited += commandPoll {
		c.Sleep(commandPoll)
		styled, ok := p.CaptureStyled()
		if !ok {
			continue
		}
		st := screen.Read(styled)
		if screen.IsLaunchConfirm(st.Plain) {
			if answered {
				continue // the question is still drawn; the key went in a moment ago
			}
			if !st.Menu.YesFocused() {
				// Not a question to answer for the person: close it, and the command is not applied.
				_ = p.Keys("Escape")
				return ErrCommandNotApplied
			}
			if err := p.Keys("Enter"); err != nil {
				return err
			}
			answered, limit = true, limit+commandAfterConfirm
			continue
		}
		if applied(st.Plain) > was {
			return nil
		}
		if answered && screen.CountKept(st.Plain) > kept {
			return ErrCommandDeclined
		}
	}
	return ErrCommandNotApplied
}
