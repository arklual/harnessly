package typist

import (
	"errors"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/ly-solutions/harnessly/internal/screen"
	"github.com/ly-solutions/harnessly/internal/wire"
)

// The keys of the agent's dialogs: a question answered, a permission or a plan decided. Like a message they go in
// under the pane's lock, and they count only once the dialog has left the screen.

// ErrDialogStayed: the keys went in and the dialog is still on the screen.
var ErrDialogStayed = errors.New("typist: the dialog is still on the screen")

// ChatAbout closes a question dialog by its "Chat about this" row; false when the row is not there or the dialog
// stayed.
func ChatAbout(p Pane, c Clock) bool { return chatAbout(p, c) }

// Answer types the answers of a question dialog, one group of keys per question, and waits for it to go.
func Answer(p Pane, c Clock, shapes []screen.QuestionShape, choices []screen.QuestionChoice) error {
	if err := screen.ValidateAnswerRequest(shapes, choices); err != nil {
		return err
	}
	if err := screen.PlayAnswerSteps(screen.BuildAnswerSteps(shapes, choices), keyIO{p, c}); err != nil {
		return err
	}
	if !screen.WaitForQuestionGone(p.Capture, c.Sleep) {
		return ErrDialogStayed
	}
	return nil
}

// pickConfirm is how long a decided menu has to leave the screen.
const pickConfirm = 3 * time.Second

// ErrMenuChanged: the menu on the screen is not the one the person decided on — another tool call asks, or the
// options differ — so no key was pressed.
var ErrMenuChanged = errors.New("typist: the menu on the screen is not the one decided on")

// PickWant is the menu a person decided on and the option they chose, as the gate showed them.
type PickWant struct {
	// N is the option's number (1-based) and Label its text without the number, as the screen showed them.
	N     int
	Label string
	// Plan: the menu is a plan's approval, not a tool's permission.
	Plan bool
	// Command is the tool call the permission asks about ("" for a plan, or when the gate did not know it).
	Command string
}

// OptionLabel is a menu line's text without its number: "2. Yes, and don't ask again" → "Yes, and don't ask again".
func OptionLabel(line string) string {
	label := strings.TrimSpace(line)
	if num, rest, ok := strings.Cut(label, ". "); ok {
		if _, err := strconv.Atoi(num); err == nil {
			return strings.TrimSpace(rest)
		}
	}
	return label
}

// optionOf is the label of the option numbered n on the screen: the line that carries the number, else the nth line.
func optionOf(options []string, n int) (string, bool) {
	for _, line := range options {
		t := strings.TrimSpace(line)
		if num, _, ok := strings.Cut(t, ". "); ok && num == strconv.Itoa(n) {
			return OptionLabel(t), true
		}
	}
	if n >= 1 && n <= len(options) {
		return OptionLabel(options[n-1]), true
	}
	return "", false
}

// commandKeys are the pieces of a tool call's summary a dialog shows: the start of its first line, and, for a path the
// dialog shortens from the left, its end. A dialog that wraps or truncates a long command still carries one of them.
func commandKeys(summary string) []string {
	line, _, _ := strings.Cut(strings.TrimSpace(summary), "\n")
	rs := []rune(strings.Join(strings.Fields(strings.TrimPrefix(strings.TrimSpace(line), "$ ")), " "))
	if len(rs) == 0 {
		return nil
	}
	head := string(rs[:min(len(rs), 40)])
	if len(rs) <= 40 {
		return []string{head}
	}
	return []string{head, string(rs[len(rs)-25:])}
}

// A summary that names its tool first ("Read /a/b.png") is not what the dialog draws. Claude 2.1.310 draws such a
// dialog in a fixed layout below the screen's last solid rule: a title that names the tool's kind ("Read outside the
// working directories"), a dashed rule, the call alone on its line («Read(/a/b.png)», cut with «…» when long), a
// dashed rule, then a body the agent's call may fill with any text. The call is taken only from that layout: its line
// must be the call and nothing else, the title must name the tool, and a cut call needs its whole argument on the
// call's own output line («⎿  /a/b.png») just above the dialog. Anything else is not decided from the page.
var (
	toolSummaryRE = regexp.MustCompile(`^([A-Z][A-Za-z]+) (.+)$`)
	solidRuleRE   = regexp.MustCompile(`^` + sp + `*─{20,}` + sp + `*$`)
	dashedRuleRE  = regexp.MustCompile(`^` + sp + `*╌{20,}` + sp + `*$`)
)

// drawnCutMin: a call the dialog cuts with «…» shows at least this much of its argument.
const drawnCutMin = 40

// toolCall is the tool and the argument of a summary that names its tool first; false for a shell command's.
func toolCall(summary string) (tool, arg string, ok bool) {
	line, _, _ := strings.Cut(strings.TrimSpace(summary), "\n")
	line = strings.TrimSpace(line)
	if strings.HasPrefix(line, "$") {
		return "", "", false
	}
	m := toolSummaryRE.FindStringSubmatch(line)
	if m == nil || strings.TrimSpace(m[2]) == "" {
		return "", "", false
	}
	return m[1], strings.TrimSpace(m[2]), true
}

// nextLine is the index of the first non-blank line at or after i, len(lines) when none.
func nextLine(lines []string, i int) int {
	for i < len(lines) && blank(lines[i]) {
		i++
	}
	return i
}

// drawnCall: the dialog below the screen's last solid rule asks about this very call, in the layout above.
func drawnCall(plain, tool, arg string) bool {
	lines := strings.Split(plain, "\n")
	rule := -1
	for i := len(lines) - 1; i >= 0 && rule < 0; i-- {
		if solidRuleRE.MatchString(lines[i]) {
			rule = i
		}
	}
	if rule < 0 {
		return false
	}
	title := nextLine(lines, rule+1)
	if title >= len(lines) || !strings.Contains(strings.ToLower(lines[title]), strings.ToLower(tool)) ||
		title+3 >= len(lines) || !dashedRuleRE.MatchString(lines[title+1]) || !dashedRuleRE.MatchString(lines[title+3]) {
		return false
	}
	call := strings.TrimSpace(lines[title+2])
	inner, isCall := strings.CutPrefix(call, tool+"(")
	if !isCall {
		return false
	}
	if inner == arg+")" {
		return true
	}
	cut, isCut := strings.CutSuffix(inner, "…")
	if !isCut || strings.Contains(cut, ")") || len([]rune(cut)) < drawnCutMin || !strings.HasPrefix(arg, cut) {
		return false
	}
	// A cut call could be the start of another one: its whole argument must be the call's output line above.
	detail := rule - 1
	for detail >= 0 && blank(lines[detail]) {
		detail--
	}
	if detail < 0 {
		return false
	}
	shown, isDetail := strings.CutPrefix(strings.TrimSpace(lines[detail]), "⎿")
	return isDetail && strings.TrimSpace(shown) == arg
}

// matches: the screen shows the menu the person decided on.
func (w PickWant) matches(s Screen) error {
	kind := MenuPermission
	if w.Plan {
		kind = MenuPlan
	}
	if !s.Readable || s.Menu != kind {
		return ErrMenuChanged
	}
	label, ok := optionOf(s.Options, w.N)
	if !ok || strings.Join(strings.Fields(label), " ") != strings.Join(strings.Fields(w.Label), " ") {
		return ErrMenuChanged
	}
	if tool, arg, ok := toolCall(w.Command); ok {
		if !drawnCall(s.Plain, tool, arg) {
			return ErrMenuChanged
		}
	} else if keys := commandKeys(w.Command); len(keys) > 0 {
		plain := strings.Join(strings.Fields(s.Plain), " ")
		if !slices.ContainsFunc(keys, func(k string) bool { return strings.Contains(plain, k) }) {
			return ErrMenuChanged
		}
	}
	return nil
}

// Pick presses the chosen option of a permission or a plan menu and waits for the menu to go. It looks at the screen
// first, under the lock the caller holds: a menu that changed since the person decided (another tool call, other
// options) gets no key, because the number would approve what they did not see.
func Pick(p Pane, c Clock, provider wire.Provider, want PickWant) error {
	if err := want.matches(Look(p, provider)); err != nil {
		return err
	}
	if err := p.Keys(strconv.Itoa(want.N)); err != nil {
		return err
	}
	for waited := time.Duration(0); waited < pickConfirm; waited += confirmPoll {
		c.Sleep(confirmPoll)
		styled, ok := p.CaptureStyled()
		if !ok {
			continue
		}
		if s := Read(styled, provider); s.Menu != MenuPermission && s.Menu != MenuPlan {
			return nil
		}
	}
	return ErrDialogStayed
}

// Interrupt presses Escape once.
func Interrupt(p Pane) error { return p.Keys("Escape") }

type keyIO struct {
	p Pane
	c Clock
}

func (k keyIO) Key(name string) error  { return k.p.Keys(name) }
func (k keyIO) Text(text string) error { return k.p.Paste(text) }
func (k keyIO) Sleep(d time.Duration)  { k.c.Sleep(d) }
