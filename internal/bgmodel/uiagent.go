package bgmodel

import (
	"context"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/ly-solutions/harnessly/internal/locale"
)

// The agent of the interface (HRN-1381): a person says in words what they want of the window («открой настройку
// плагинов», «выключи продолжение после лимита») and a quick model answers at once, without a chat or a terminal. It
// can do two things besides answering: take the person to a place of the window, and offer to change a setting (the
// page asks the person before it changes anything). Both come as the first line of the model's answer, so the page
// acts on it before the words are written.

// UIPlace is a place of the window the agent can take the person to: a section of Settings, a screen, a setting as
// its page names it. ID is the page's own address of it; Words are other words it is found by.
type UIPlace struct {
	ID    string `json:"id"`
	Title string `json:"title"`
	Words string `json:"words,omitempty"`
}

// UIOption is one value a setting takes.
type UIOption struct {
	Value string
	Label string
}

// UISetting is a setting of the catalog as the agent is shown it.
type UISetting struct {
	Key        string
	Section    string
	Title      string
	Kind       string
	Options    []UIOption
	Min, Max   *int
	Value      string
	ValueLabel string
}

// The kinds of a UIAction.
const (
	UIActGo  = "go"
	UIActSet = "set"
)

// UIAction is what the agent does besides answering: Place to go to, or Key to change to Value (Label in words).
type UIAction struct {
	Kind  string
	Place string
	Key   string
	Value string
	Label string
}

// mapLine is a line of the window's map as the page writes it (features/settings/agent-map): «- <name>: /<path>».
var mapLine = regexp.MustCompile(`^\s*-\s*(.+?):\s*(/(?:[^/\s]\S*)?)\s*$`)

// PlacesOfMap reads the window's map: each line «- <name>: /<path>» is a place whose id is its path; other lines (the
// map's heading) are left out.
func PlacesOfMap(text string) []UIPlace {
	var out []UIPlace
	for _, line := range strings.Split(text, "\n") {
		if m := mapLine.FindStringSubmatch(line); m != nil {
			out = append(out, UIPlace{ID: m[2], Title: strings.TrimSpace(m[1])})
		}
	}
	return out
}

// The bounds of one request.
const (
	UIPlacesMax   = 160
	UISettingsMax = 80
	UIQuestionMax = 400
)

// uiHead is the first line of the model's answer: «GO <place>», «SET <key> = <value>» or «-».
var uiHead = regexp.MustCompile(`^\s*(?:(GO)\s+(\S+)|(SET)\s+(\S+)\s*=\s*(.+?)|(-))\s*$`)

func uiAgentCall(question, page string, places []UIPlace, settings []UISetting) Call {
	if len(places) > UIPlacesMax {
		places = places[:UIPlacesMax]
	}
	if len(settings) > UISettingsMax {
		settings = settings[:UISettingsMax]
	}
	system := locale.Pick(
		"You are the assistant of the harnessly window. You see the places of the window and the settings below. Write the first line as one of: «GO <place id>» to take the person to a place; «SET <setting key> = <value>» to change a setting (the window asks the person first; use only a value the setting lists); «-» when there is nothing to do. Then, on the next line, answer in one short sentence, in the language of the request: what you opened, or where to find it; after SET say what you offer to change, never that it is changed (the person has not said yes yet). Never say you cannot open something that is listed. No markdown.",
		"Ты помощник окна harnessly. Ниже места окна и настройки. Первой строкой напиши одно из: «GO <id места>» — перевести человека туда; «SET <ключ настройки> = <значение>» — поменять настройку (окно сначала спросит человека; бери только значение из списка настройки); «-» — если делать нечего. Затем со следующей строки ответь одним коротким предложением на языке просьбы: что открыл или где это найти; после SET скажи, что предлагаешь поменять, и не пиши, что уже поменял (человек ещё не согласился). Никогда не говори, что не можешь открыть место из списка. Без разметки.")
	var b strings.Builder
	b.WriteString(locale.Pick("Places (id — name; other words):\n", "Места (id — название; другие слова):\n"))
	for _, p := range places {
		b.WriteString(clipRunes(p.ID, 80) + " — " + clipRunes(p.Title, 80))
		if w := clipRunes(p.Words, 160); w != "" {
			b.WriteString("; " + w)
		}
		b.WriteString("\n")
	}
	if len(settings) > 0 {
		b.WriteString(locale.Pick("\nSettings (key — name [section]: now; values):\n", "\nНастройки (ключ — название [раздел]: сейчас; значения):\n"))
		for _, s := range settings {
			b.WriteString(clipRunes(s.Key, 80) + " — " + clipRunes(s.Title, 100) + " [" + clipRunes(s.Section, 40) + "]: " + clipRunes(s.ValueLabel, 40))
			if vals := settingValues(s); vals != "" {
				b.WriteString("; " + vals)
			}
			b.WriteString("\n")
		}
	}
	if page = clipRunes(page, 80); page != "" {
		b.WriteString(locale.Pick("\nThe person is at: ", "\nЧеловек сейчас на: ") + page + "\n")
	}
	b.WriteString(locale.Pick("\nRequest: ", "\nПросьба: ") + clipRunes(question, UIQuestionMax) + "\n")
	return Call{System: system, Prompt: b.String(), MaxTokens: 200, Timeout: 15 * time.Second, Quick: true}
}

func settingValues(s UISetting) string {
	switch {
	case len(s.Options) > 0:
		parts := make([]string, 0, len(s.Options))
		for _, o := range s.Options {
			parts = append(parts, o.Value+"="+o.Label)
		}
		return strings.Join(parts, ", ")
	case s.Kind == "bool":
		return "on, off"
	case s.Min != nil && s.Max != nil:
		return strconv.Itoa(*s.Min) + "…" + strconv.Itoa(*s.Max)
	}
	return ""
}

// uiActionOf reads the head line; nil for «-», for a line that is not a head, or for an action the request does not
// allow (a place or a setting it did not list, a value the setting does not take).
func uiActionOf(line string, places []UIPlace, settings []UISetting) (act *UIAction, isHead bool) {
	m := uiHead.FindStringSubmatch(line)
	if m == nil {
		return nil, false
	}
	switch {
	case m[1] != "":
		id := strings.Trim(m[2], "«»\"'`")
		k := slices.IndexFunc(places, func(p UIPlace) bool { return p.ID == id })
		if k < 0 {
			return nil, true
		}
		return &UIAction{Kind: UIActGo, Place: id, Label: places[k].Title}, true
	case m[3] != "":
		key, value := strings.Trim(m[4], "«»\"'`"), strings.Trim(strings.TrimSpace(m[5]), "«»\"'`")
		k := slices.IndexFunc(settings, func(s UISetting) bool { return s.Key == key })
		if k < 0 {
			return nil, true
		}
		label, ok := settingTakes(settings[k], value)
		if !ok || value == settings[k].Value {
			return nil, true
		}
		return &UIAction{Kind: UIActSet, Key: key, Value: value, Label: label}, true
	}
	return nil, true
}

// settingTakes says whether the setting takes the value, and its words.
func settingTakes(s UISetting, value string) (string, bool) {
	if len(s.Options) > 0 {
		k := slices.IndexFunc(s.Options, func(o UIOption) bool { return o.Value == value || strings.EqualFold(o.Label, value) })
		if k < 0 {
			return "", false
		}
		return s.Options[k].Label, true
	}
	switch s.Kind {
	case "bool":
		if value == "on" {
			return locale.Pick("On", "Вкл"), true
		}
		if value == "off" {
			return locale.Pick("Off", "Выкл"), true
		}
		return "", false
	case "number":
		n, err := strconv.Atoi(value)
		if err != nil || (s.Min != nil && n < *s.Min) || (s.Max != nil && n > *s.Max) {
			return "", false
		}
		return value, true
	}
	return "", false
}

// UIAgentStream answers a request to the window. onAction is called once, as soon as the head line is read and only
// for an action the request allows; onDelta gets the words of the answer as they come. text is the whole answer
// without the head. used is false when no model can answer.
func (r *Runner) UIAgentStream(ctx context.Context, question, page string, places []UIPlace, settings []UISetting,
	onAction func(UIAction), onDelta func(string)) (text string, act *UIAction, used bool, err error) {
	call := uiAgentCall(question, page, places, settings)
	var head strings.Builder
	read := false
	var body strings.Builder
	pass := func(piece string) {
		if piece == "" {
			return
		}
		// The answer starts after the head: no blank start in the field.
		if body.Len() == 0 {
			piece = strings.TrimLeft(piece, " \t\r\n")
			if piece == "" {
				return
			}
		}
		body.WriteString(piece)
		onDelta(piece)
	}
	take := func(line string) (rest string) {
		read = true
		a, isHead := uiActionOf(line, places, settings)
		if !isHead {
			return line
		}
		if a != nil {
			act = a
			onAction(*a)
		}
		return ""
	}
	_, used, err = r.RunStream(ctx, FeatureUIAgent, call, func(piece string) {
		if read {
			pass(piece)
			return
		}
		head.WriteString(piece)
		s := head.String()
		i := strings.IndexByte(s, '\n')
		if i < 0 {
			return
		}
		if line := take(s[:i]); line != "" {
			pass(line + "\n")
		}
		pass(s[i+1:])
	})
	if !used || err != nil {
		return "", act, used, err
	}
	if !read {
		// The whole answer was one line: a head alone, or words alone.
		if line := take(head.String()); line != "" {
			pass(line)
		}
	}
	text = strings.TrimSpace(body.String())
	if text == "" && act == nil {
		return "", nil, true, &Error{Reason: ReasonEmpty}
	}
	return text, act, true, nil
}
