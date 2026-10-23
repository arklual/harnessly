package typist

import (
	"regexp"
	"strings"
	"time"
)

const (
	imageConfirmBase     = 5 * time.Second
	imageConfirmPerImage = 1500 * time.Millisecond
	imagePoll            = 80 * time.Millisecond
)

var pathSpecialChar = regexp.MustCompile("[ \t\\\\'\"(){}\\[\\]!#$&;`|*?<>~^%]")

// EscapePathForPrompt puts a backslash before the characters an agent's prompt would read specially in a pasted path.
func EscapePathForPrompt(path string) string { return pathSpecialChar.ReplaceAllString(path, `\$0`) }

// pasteImages pastes picture paths and waits until the screen shows a reference for each that the screen before did
// not have. Claude turns every path of one paste into its own reference (batch); Codex reads one path per paste.
func pasteImages(paths []string, batch bool, p Pane, c Clock) error {
	groups := [][]string{paths}
	if !batch {
		groups = nil
		for _, path := range paths {
			groups = append(groups, []string{path})
		}
	}
	before, _ := p.Capture()
	attached := 0
	for _, g := range groups {
		escaped := make([]string, len(g))
		for i, path := range g {
			escaped[i] = EscapePathForPrompt(path)
		}
		if err := p.Paste(strings.Join(escaped, " ")); err != nil {
			return err
		}
		attached += len(g)
		if !waitForImages(p, attached, before, imageConfirmBase+imageConfirmPerImage*time.Duration(len(g)-1), c) {
			return errPicture
		}
	}
	return nil
}

// waitForImages polls the plain screen until expected references are new on it, or timeout passes.
func waitForImages(p Pane, expected int, before string, timeout time.Duration, c Clock) bool {
	deadline := c.Now().Add(timeout)
	for {
		if s, ok := p.Capture(); ok && NewImageRefs(before, s) >= expected {
			return true
		}
		if !c.Now().Add(imagePoll).Before(deadline) {
			return false
		}
		c.Sleep(imagePoll)
	}
}
