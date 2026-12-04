package dot

import (
	"crypto/sha256"
	"encoding/hex"
	"regexp"
	"strings"
	"time"
)

// closedStatuses are external tracker/MR states that never deserve waking an LLM.
var closedStatuses = map[string]bool{
	"done":      true,
	"closed":    true,
	"merged":    true,
	"resolved":  true,
	"rejected":  true,
	"cancelled": true,
	"canceled":  true,
	"verified":  true,
	"completed": true,
	"wontfix":   true,
	"duplicate": true,
	"выполнено": true,
	"закрыта":   true,
	"закрыто":   true,
	"отклонено": true,
	"отменено":  true,
	"смержено":  true,
}

// externalSources are inputs authored by people outside our team / public internet;
// Hub enforces read-only + draft mode in code regardless of prompt text.
var externalSources = map[string]bool{
	"github":         true,
	"github-public":  true,
	"partner-tg":     true,
	"partner-mail":   true,
	"mail-external":  true,
	"telegram-group": true,
}

// NormalizeSourceKind determines whether an inbound event is "own" or "external".
func NormalizeSourceKind(source, explicit string) string {
	switch strings.ToLower(strings.TrimSpace(explicit)) {
	case SourceExternal:
		return SourceExternal
	case SourceOwn:
		return SourceOwn
	}
	if externalSources[strings.ToLower(strings.TrimSpace(source))] {
		return SourceExternal
	}
	return SourceOwn
}

// SafetyModeFor enforces read-only + draft for external inputs in code.
func SafetyModeFor(sourceKind string) string {
	if sourceKind == SourceExternal {
		return SafetyReadOnlyDraft
	}
	return SafetyFull
}

// EvaluateDelta applies deterministic 0-token filtering to an inbound delta before queuing any LLM worker.
// It drops empty payloads, closed/done items, stale >14d backlog, and events matching an open active chat.
func EvaluateDelta(ev DeltaEvent, now time.Time, activeChats map[string]bool) FilterDecision {
	srcKind := NormalizeSourceKind(ev.Source, ev.SourceKind)
	safety := SafetyModeFor(srcKind)

	dedupe := strings.TrimSpace(ev.DedupeKey)
	if dedupe == "" {
		dedupe = buildDedupeKey(ev)
	}

	// 1. Drop empty / no-text events (fixes the 84% empty fast-track burn).
	if strings.TrimSpace(ev.Title) == "" && strings.TrimSpace(ev.Text) == "" {
		return FilterDecision{Allow: false, Reason: "skipped_empty", SourceKind: srcKind, SafetyMode: safety, DedupeKey: dedupe}
	}

	// 2. Drop already Done / Closed / Merged / Resolved items.
	if st := strings.ToLower(strings.TrimSpace(ev.ExternalStatus)); st != "" && closedStatuses[st] {
		return FilterDecision{Allow: false, Reason: "skipped_done", SourceKind: srcKind, SafetyMode: safety, DedupeKey: dedupe}
	}

	// 3. Drop stale backlog older than 14 days without fresh updates.
	if ev.UpdatedAt > 0 {
		updated := time.UnixMilli(ev.UpdatedAt)
		if now.Sub(updated) > StaleDeltaAge {
			return FilterDecision{Allow: false, Reason: "skipped_stale", SourceKind: srcKind, SafetyMode: safety, DedupeKey: dedupe}
		}
	}

	// 4. Drop if the person already has an open active chat working on the same reference: the event's own ref, else
	// the keys its title names (HRN-1914).
	for _, ref := range eventRefs(ev) {
		if activeChats[ref] {
			return FilterDecision{Allow: false, Reason: "skipped_active_chat", SourceKind: srcKind, SafetyMode: safety, DedupeKey: dedupe}
		}
		for _, r := range ev.ActiveChatRefs {
			if strings.EqualFold(strings.TrimSpace(r), ref) {
				return FilterDecision{Allow: false, Reason: "skipped_active_chat", SourceKind: srcKind, SafetyMode: safety, DedupeKey: dedupe}
			}
		}
	}

	return FilterDecision{
		Allow:      true,
		SourceKind: srcKind,
		SafetyMode: safety,
		DedupeKey:  dedupe,
	}
}

// eventRefs are the references an inbound event is about, upper-cased: its externalRef when it names one, else the
// keys, MRs and board links in its title. The text is left out: a comment that mentions another task is not about it.
func eventRefs(ev DeltaEvent) []string {
	if ref := strings.TrimSpace(ev.ExternalRef); ref != "" {
		return []string{strings.ToUpper(ref)}
	}
	refs := ExtractRefs(ev.Title)
	for i, r := range refs {
		refs[i] = strings.ToUpper(r)
	}
	return refs
}

func buildDedupeKey(ev DeltaEvent) string {
	h := sha256.New()
	h.Write([]byte(strings.ToLower(strings.TrimSpace(ev.Source))))
	h.Write([]byte{0})
	h.Write([]byte(strings.ToUpper(strings.TrimSpace(ev.ExternalRef))))
	h.Write([]byte{0})
	h.Write([]byte(strings.TrimSpace(ev.Title)))
	h.Write([]byte{0})
	h.Write([]byte(strings.TrimSpace(ev.Text)))
	return hex.EncodeToString(h.Sum(nil))[:24]
}

var (
	reIssueKey = regexp.MustCompile(`\b[A-Z]{2,8}-\d+\b`)
	reMRRef    = regexp.MustCompile(`(?i)\bMR\s*!\d+\b`)
	reBoardURL = regexp.MustCompile(`https?://[^/\s]+/b/[A-Za-z0-9_-]+`)
)

// ExtractRefs deterministically extracts canonical references (tracker issue keys, MR !123, board URLs)
// from text so chats/notes can auto-link to existing active cases without LLM calls or silent case creation.
func ExtractRefs(text string) []string {
	seen := map[string]bool{}
	var out []string
	add := func(v string) {
		v = strings.TrimSpace(v)
		if v == "" || seen[v] {
			return
		}
		seen[v] = true
		out = append(out, v)
	}
	for _, m := range reIssueKey.FindAllString(text, -1) {
		add(strings.ToUpper(m))
	}
	for _, m := range reMRRef.FindAllString(text, -1) {
		add(strings.ToUpper(strings.Join(strings.Fields(m), " ")))
	}
	for _, m := range reBoardURL.FindAllString(text, -1) {
		add(m)
	}
	return out
}
