// Package peers is how agents of different conversations — on this machine or on another machine of the fleet — write
// to each other: who may write here (the allow-list), how a message from another agent reaches a conversation (typed
// into its agent as a <peer-message> envelope, never as the person's own words), the list of chats an agent may write
// to, and the audit of what went in and out.
//
// The sender's identity is never taken from the message: on this machine it is the runtime itself; from another machine
// it is a token the fleet's gateway signed with this runtime's own secret (the machine auth the gateway already uses
// for page sessions), see identity.go.
package peers

import (
	"html"
	"regexp"
	"strings"
)

// Tag is the envelope's element: what the agent reads, and what the feed recognizes as another agent's message.
const Tag = "peer-message"

// Envelope is a message from another agent as it is typed into the receiving agent.
type Envelope struct {
	ID string
	// Person is the sender's owner as people call them (Роман), Machine the sender's machine (dev-department), Chat the
	// sender's chat title.
	Person  string
	Machine string
	Chat    string
	// Ref is where an answer goes: "<machine>/<conversation id>".
	Ref string
	// Via is who wrote it: "agent", or "person" for a reply the owner typed in the card.
	Via  string
	Text string
}

var (
	envelopeRE = regexp.MustCompile(`(?s)^\s*<peer-message\b([^>]*)>\n?(.*?)\n?</peer-message>\s*$`)
	attrRE     = regexp.MustCompile(`([a-z-]+)="([^"]*)"`)
	// pastedRE is a paste as Claude Code records it; a long message typed by the outbox comes back wrapped in one.
	pastedRE = regexp.MustCompile(`(?s)^\s*<pasted_content id="([^"]+)">\n?(.*?)\n?</pasted_content id="([^"]+)">\s*$`)
	closeRE  = regexp.MustCompile(`(?i)</\s*peer-message\s*>`)
)

func attr(s string) string { return html.EscapeString(strings.ReplaceAll(s, "\n", " ")) }

// Wrap is the text typed into the receiving agent. A closing tag inside the text is neutralized, so a message cannot end
// its own envelope and pass the rest off as the person's words.
func Wrap(e Envelope) string {
	var b strings.Builder
	b.WriteString("<" + Tag)
	for _, kv := range [][2]string{{"id", e.ID}, {"person", e.Person}, {"machine", e.Machine}, {"chat", e.Chat},
		{"ref", e.Ref}, {"via", e.Via}} {
		if kv[1] != "" {
			b.WriteString(" " + kv[0] + `="` + attr(kv[1]) + `"`)
		}
	}
	if e.Ref != "" {
		b.WriteString(` reply="harnessly peers send ` + attr(e.Ref) + ` -"`)
	}
	b.WriteString(">\n")
	b.WriteString(closeRE.ReplaceAllString(strings.TrimSpace(e.Text), "</peer-message\u200b>"))
	b.WriteString("\n</" + Tag + ">")
	return b.String()
}

// Parse reads an envelope back from a user entry's text (unwrapping the paste Claude Code may have recorded it as).
func Parse(text string) (Envelope, bool) {
	if m := pastedRE.FindStringSubmatch(text); m != nil && m[1] == m[3] {
		text = m[2]
	}
	m := envelopeRE.FindStringSubmatch(text)
	if m == nil {
		return Envelope{}, false
	}
	e := Envelope{Text: m[2]}
	for _, a := range attrRE.FindAllStringSubmatch(m[1], -1) {
		v := html.UnescapeString(a[2])
		switch a[1] {
		case "id":
			e.ID = v
		case "person":
			e.Person = v
		case "machine":
			e.Machine = v
		case "chat":
			e.Chat = v
		case "ref":
			e.Ref = v
		case "via":
			e.Via = v
		}
	}
	return e, true
}
