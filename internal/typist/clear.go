package typist

import (
	"regexp"
	"strings"
	"time"

	"github.com/ly-solutions/harnessly/internal/screen"
	"github.com/ly-solutions/harnessly/internal/wire"
)

// Clearing the box. Claude Code's ctrl+u deletes from the cursor to the start of the row (a wrapped row, or a newline),
// so a long text goes row by row; it never interrupts a turn and never exits, where ctrl+c, in a working agent,
// interrupts the turn and keeps the text (verified on Claude Code 2.1.310). Only text of ours is cleared: a message a
// try left in the box, or a command of the harness that did not go through. Someone's draft is never touched.

const (
	clearStep    = 60 * time.Millisecond
	clearMaxKeys = 40
)

// harnessCommand is a setting command the harness types (SetModel, SetEffort): left in the box, it is ours to clear.
var harnessCommand = regexp.MustCompile(`^/(?:model|effort)(?:` + sp + `+` + nsp + `+)?$`)

// HarnessLeftover: the box holds nothing but a setting command of the harness.
func HarnessLeftover(s Screen, provider wire.Provider) bool {
	return provider != wire.ProviderCodex && s.Readable && s.Input != "" &&
		harnessCommand.MatchString(strings.TrimFunc(s.Box, isSpaceRune))
}

func isSpaceRune(r rune) bool { return blank(string(r)) }

// ClearOwn empties Claude's box of text — what it holds must be a piece of text, else nothing is pressed — row by row
// with ctrl+u, looking after every key: it stops as soon as the box holds anything that is not a piece of text (the
// person started typing). True when the box ended empty.
func ClearOwn(p Pane, c Clock, provider wire.Provider, text string) bool {
	if provider == wire.ProviderCodex {
		return false
	}
	for keys := 0; ; keys++ {
		view := Look(p, provider)
		switch {
		case !view.Readable || !view.InputLine:
			return false
		case blank(view.Input):
			return true
		case keys >= clearMaxKeys || !screen.ClaudeBoxPieceOf(unwrapRefs(view.Box), text):
			return false
		}
		if p.Keys("C-u") != nil {
			return false
		}
		c.Sleep(clearStep)
	}
}
