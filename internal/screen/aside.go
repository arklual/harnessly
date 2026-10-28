package screen

import "strings"

// Aside is a screen of Claude Code the person opened in the terminal and left over the input box: a message from the
// chat cannot go in while it is up, and Esc closes it without changing anything.
type Aside string

const (
	NoAside     Aside = ""
	AsideLogin  Aside = "login"  // /login: «Select login method» or «Paste code here if prompted»
	AsideModel  Aside = "model"  // the /model picker
	AsideEffort Aside = "effort" // the /effort slider
)

const asideLines = 25

// ClaudeAside reads which aside is up at the bottom of a plain screen. Only screens whose own footer says Esc cancels
// them count, and only these: the trust dialog and the first-run login say «Esc to cancel» too, and there Esc quits
// Claude or does nothing — those are never closed.
func ClaudeAside(plain string) Aside {
	lines := tail(trimEndLines(plain), asideLines)
	var login, escOnly, modelFooter, effortFooter bool
	for _, line := range lines {
		text := trim(line)
		switch {
		case text == "Esc to cancel":
			escOnly = true
		case strings.Contains(text, "Enter to set as default") && strings.Contains(text, "Esc to cancel"):
			modelFooter = true
		case strings.Contains(text, "to adjust") && strings.Contains(text, "Esc to cancel"):
			effortFooter = true
		case strings.HasPrefix(text, "Select login method:") || strings.HasPrefix(text, "Paste code here if prompted"):
			login = true
		}
	}
	switch {
	case login && escOnly:
		return AsideLogin
	case modelFooter:
		return AsideModel
	case effortFooter:
		return AsideEffort
	}
	return NoAside
}
