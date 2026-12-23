package dot

import (
	"context"
	"fmt"
	"math"
	"sort"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/ly-solutions/harnessly/internal/hub/store"
)

// TargetSuggestion is a precomputed, ready-to-show Tab prompt candidate (HRN-2242).
type TargetSuggestion struct {
	ID          string  `json:"id"`
	Text        string  `json:"text"`
	Surface     string  `json:"surface"` // new_chat | chat_return
	Source      string  `json:"source"`  // metis_case | metis_alert | metis_trigger
	SourceRef   string  `json:"sourceRef"`
	Confidence  float64 `json:"confidence"`
	SafetyClass string  `json:"safetyClass"`
	ProjectHint string  `json:"projectHint,omitempty"`
	Reason      string  `json:"reason,omitempty"`
	UpdatedAt   int64   `json:"updatedAt"`
}

// TargetQuery scopes target suggestion lookup.
type TargetQuery struct {
	ConversationID string
	ProjectID      string
	Cwd            string
	Limit          int
}

const (
	targetCacheTTL           = 2 * time.Minute
	targetSettledWindow      = 12 * time.Hour
	targetCalibrationWindow  = 30 * 24 * time.Hour
	defaultPromptConfidence  = 0.65
	minCalibratedConfidence  = 0.55
	maxCalibratedConfidence  = 0.78
	minCalibrationSamples    = 15
	maxTargetPromptRunes     = 160
	maxPreferenceSummaryRune = 400
)

type targetCacheEntry struct {
	at    time.Time
	items []TargetSuggestion
}

var targetCache struct {
	mu    sync.Mutex
	users map[string]targetCacheEntry
}

// InvalidateTargetSuggestions drops cached precomputed candidates for userID so the next read recomputes immediately.
func InvalidateTargetSuggestions(userID string) {
	if userID == "" {
		return
	}
	targetCache.mu.Lock()
	delete(targetCache.users, userID)
	targetCache.mu.Unlock()
}

// TargetSuggestions returns ranked precomputed prompt candidates for new_chat (global) or chat_return (scoped strictly to conversationID).
func (s *Service) TargetSuggestions(ctx context.Context, userID string, q TargetQuery) ([]TargetSuggestion, error) {
	if userID == "" {
		return nil, nil
	}
	limit := q.Limit
	if limit <= 0 || limit > 5 {
		limit = 3
	}
	if q.ConversationID != "" {
		return s.chatReturnSuggestions(ctx, userID, q.ConversationID, limit)
	}
	now := s.d.Now()
	all, err := s.cachedGlobalTargets(ctx, userID, now)
	if err != nil {
		return nil, err
	}
	if len(all) == 0 {
		return nil, nil
	}
	// Prefer candidates matching the selected project/folder when provided, without hiding urgent alerts.
	projectNeedle := strings.ToLower(strings.TrimSpace(q.ProjectID))
	cwdNeedle := strings.ToLower(strings.TrimSpace(lastPathPart(q.Cwd)))
	ranked := make([]TargetSuggestion, len(all))
	copy(ranked, all)
	if projectNeedle != "" || cwdNeedle != "" {
		sort.SliceStable(ranked, func(i, j int) bool {
			mi := matchesProject(ranked[i], projectNeedle, cwdNeedle)
			mj := matchesProject(ranked[j], projectNeedle, cwdNeedle)
			if mi != mj {
				return mi
			}
			return ranked[i].Confidence > ranked[j].Confidence
		})
	}
	if len(ranked) > limit {
		ranked = ranked[:limit]
	}
	return ranked, nil
}

func (s *Service) cachedGlobalTargets(ctx context.Context, userID string, now time.Time) ([]TargetSuggestion, error) {
	targetCache.mu.Lock()
	if targetCache.users == nil {
		targetCache.users = map[string]targetCacheEntry{}
	}
	if entry, ok := targetCache.users[userID]; ok && now.Sub(entry.at) < targetCacheTTL {
		out := append([]TargetSuggestion(nil), entry.items...)
		targetCache.mu.Unlock()
		return out, nil
	}
	targetCache.mu.Unlock()

	items, err := s.computeGlobalTargets(ctx, userID, now)
	if err != nil {
		return nil, err
	}
	targetCache.mu.Lock()
	if targetCache.users == nil {
		targetCache.users = map[string]targetCacheEntry{}
	}
	targetCache.users[userID] = targetCacheEntry{at: now, items: items}
	targetCache.mu.Unlock()
	return append([]TargetSuggestion(nil), items...), nil
}

func (s *Service) computeGlobalTargets(ctx context.Context, userID string, now time.Time) ([]TargetSuggestion, error) {
	settled, err := s.d.DB.S().RecentSettledPromptRefs(ctx, userID, now.Add(-targetSettledWindow).UnixMilli())
	if err != nil {
		return nil, err
	}
	affinity, _ := SourceAffinity(ctx, s.d.DB.S(), userID, now.Add(-targetCalibrationWindow).UnixMilli())
	rail, err := s.CaseRail(ctx, userID)
	if err != nil {
		return nil, err
	}

	type scored struct {
		item  TargetSuggestion
		score float64
	}
	seen := map[string]bool{}
	var candidates []scored

	// 1. Burning alerts from Rail (highest urgency).
	for _, a := range rail.Alerts {
		ref := "case:" + a.CaseID
		if a.CaseID == "" || seen[ref] || settled[ref] != "" {
			continue
		}
		text := buildTargetPrompt("Разбери алерт", a.Title, a.Sub)
		if text == "" {
			continue
		}
		seen[ref] = true
		score := 0.92 + affinity["metis_alert"]*0.08
		candidates = append(candidates, scored{
			item: TargetSuggestion{
				ID:          fmt.Sprintf("tgt:%s:%d", a.CaseID, a.StartedAt),
				Text:        text,
				Surface:     store.PromptSurfaceNewChat,
				Source:      "metis_alert",
				SourceRef:   ref,
				Confidence:  clamp01(score),
				SafetyClass: "read_only",
				ProjectHint: a.Title,
				Reason:      "blocker",
				UpdatedAt:   a.StartedAt,
			},
			score: score,
		})
	}

	// 2. Focus items (waits_me, overdue deadlines, high importance).
	for _, f := range rail.Focus.Items {
		ref := "case:" + f.CaseID
		if f.CaseID == "" || seen[ref] || settled[ref] != "" {
			continue
		}
		prefix := "Разбери задачу"
		reason := "next_step"
		base := 0.72 + float64(min(f.Importance, 5))*0.03
		if f.Overdue {
			prefix = "Закрой просроченное"
			reason = "blocker"
			base += 0.12
		} else if f.Due > 0 {
			prefix = "Проверь к сроку"
			base += 0.06
		}
		detail := f.Why
		if f.DueLabel != "" && !strings.Contains(strings.ToLower(detail), strings.ToLower(f.DueLabel)) {
			detail = strings.TrimSpace(detail + " (" + f.DueLabel + ")")
		}
		text := buildTargetPrompt(prefix, f.Title, detail)
		if text == "" {
			continue
		}
		seen[ref] = true
		score := base + affinity["metis_case"]*0.08
		candidates = append(candidates, scored{
			item: TargetSuggestion{
				ID:          fmt.Sprintf("tgt:%s:%d", f.CaseID, f.UpdatedAt),
				Text:        text,
				Surface:     store.PromptSurfaceNewChat,
				Source:      "metis_case",
				SourceRef:   ref,
				Confidence:  clamp01(score),
				SafetyClass: "read_only",
				ProjectHint: f.Title,
				Reason:      reason,
				UpdatedAt:   f.UpdatedAt,
			},
			score: score,
		})
	}

	sort.SliceStable(candidates, func(i, j int) bool {
		if candidates[i].score != candidates[j].score {
			return candidates[i].score > candidates[j].score
		}
		return candidates[i].item.UpdatedAt > candidates[j].item.UpdatedAt
	})

	out := make([]TargetSuggestion, 0, min(len(candidates), 5))
	for _, c := range candidates {
		out = append(out, c.item)
		if len(out) >= 5 {
			break
		}
	}
	return out, nil
}

// chatReturnSuggestions returns a suggestion scoped strictly to cases linked with conversationID.
func (s *Service) chatReturnSuggestions(ctx context.Context, userID, conversationID string, limit int) ([]TargetSuggestion, error) {
	now := s.d.Now()
	settled, err := s.d.DB.S().RecentSettledPromptRefs(ctx, userID, now.Add(-targetSettledWindow).UnixMilli())
	if err != nil {
		return nil, err
	}
	cases, err := s.ListCases(ctx, userID, false)
	if err != nil {
		return nil, err
	}
	var out []TargetSuggestion
	for _, c := range cases {
		if c.State.LastConversationID != conversationID {
			continue
		}
		if c.State.Phase == PhaseResolved || c.State.Phase == PhaseCancelled || c.State.Attention == AttnClosed {
			continue
		}
		ref := "case:" + c.ID
		if settled[ref] == store.PromptOutcomeDismissedEsc {
			continue
		}
		text := buildTargetPrompt("Продолжи по делу", c.Title, c.State.AttentionWhy)
		if text == "" {
			continue
		}
		out = append(out, TargetSuggestion{
			ID:          fmt.Sprintf("ret:%s:%d", c.ID, c.State.UpdatedAt),
			Text:        text,
			Surface:     store.PromptSurfaceChatReturn,
			Source:      "metis_case",
			SourceRef:   ref,
			Confidence:  0.78,
			SafetyClass: "read_only",
			ProjectHint: c.Title,
			Reason:      "next_step",
			UpdatedAt:   c.State.UpdatedAt,
		})
		if len(out) >= limit {
			break
		}
	}
	return out, nil
}

func buildTargetPrompt(prefix, title, detail string) string {
	title = cleanOneLine(title)
	detail = cleanOneLine(detail)
	if title == "" && detail == "" {
		return ""
	}
	var s string
	switch {
	case title == "":
		s = prefix + ": " + detail
	case detail == "" || strings.EqualFold(title, detail) || strings.Contains(strings.ToLower(title), strings.ToLower(detail)):
		s = prefix + ": " + title
	default:
		s = prefix + " «" + title + "» — " + detail
	}
	return clipRunes(s, maxTargetPromptRunes)
}

func cleanOneLine(s string) string {
	return strings.Join(strings.Fields(strings.TrimSpace(s)), " ")
}

func clipRunes(s string, max int) string {
	if utf8.RuneCountInString(s) <= max {
		return s
	}
	r := []rune(s)
	return strings.TrimSpace(string(r[:max-1])) + "…"
}

func lastPathPart(p string) string {
	p = strings.TrimRight(strings.TrimSpace(p), "/\\")
	if i := strings.LastIndexAny(p, "/\\"); i >= 0 {
		return p[i+1:]
	}
	return p
}

func matchesProject(item TargetSuggestion, projectNeedle, cwdNeedle string) bool {
	hay := strings.ToLower(item.ProjectHint + " " + item.Text)
	if projectNeedle != "" && strings.Contains(hay, projectNeedle) {
		return true
	}
	if cwdNeedle != "" && len(cwdNeedle) >= 3 && strings.Contains(hay, cwdNeedle) {
		return true
	}
	return false
}

func clamp01(v float64) float64 {
	return math.Max(0, math.Min(1, math.Round(v*100)/100))
}

// --- Calibration & Metis feedback loop (HRN-2245) ---

// CalibratePromptThreshold adapts the confidence threshold for showing prompt suggestions based on real impressions.
func CalibratePromptThreshold(stats store.PromptSuggestionStats) float64 {
	if stats.Impressed < minCalibrationSamples {
		return defaultPromptConfidence
	}
	// High acceptance and low dismiss → slightly lower bar; high dismiss or low acceptance → raise bar.
	t := defaultPromptConfidence
	if stats.AcceptanceRate >= 0.45 && stats.DismissRate <= 0.15 {
		t -= 0.08
	} else if stats.DismissRate >= 0.30 || stats.AcceptanceRate < 0.15 {
		t += 0.10
	} else if stats.DismissRate >= 0.20 || stats.AcceptanceRate < 0.25 {
		t += 0.05
	}
	if t < minCalibratedConfidence {
		return minCalibratedConfidence
	}
	if t > maxCalibratedConfidence {
		return maxCalibratedConfidence
	}
	return math.Round(t*100) / 100
}

// SourceAffinity computes per-source implicit feedback score in [-1, +1] from prompt_suggestions (HRN-2245).
func SourceAffinity(ctx context.Context, db store.Store, userID string, sinceMs int64) (map[string]float64, error) {
	rows, err := db.ListPromptSuggestions(ctx, userID, "", "", sinceMs, 200)
	if err != nil {
		return nil, err
	}
	sum := map[string]float64{}
	cnt := map[string]float64{}
	for _, r := range rows {
		if r.Source == "" || r.Outcome == "" {
			continue
		}
		var w float64
		switch r.Outcome {
		case store.PromptOutcomeAcceptedExact:
			w = 1.0
		case store.PromptOutcomeAcceptedEdited:
			w = 0.6
		case store.PromptOutcomeDismissedEsc:
			w = -1.0
		case store.PromptOutcomeOverridden:
			if r.DwellMs >= store.PromptSuggestionImpressionDwellMs {
				w = -0.3
			} else {
				continue
			}
		default:
			continue
		}
		sum[r.Source] += w
		cnt[r.Source]++
	}
	out := map[string]float64{}
	for src, c := range cnt {
		if c >= 3 {
			// Shrink toward 0 when sample count is small.
			out[src] = math.Round((sum[src]/(c+2))*100) / 100
		}
	}
	return out, nil
}

// BuildPreferenceSummary creates a compact (<=400 runes) summary of accepted/edited/overridden prompt patterns for Metis/suggester.
func BuildPreferenceSummary(ctx context.Context, db store.Store, userID string, sinceMs int64) (string, error) {
	rows, err := db.ListPromptSuggestions(ctx, userID, "", "", sinceMs, 100)
	if err != nil {
		return "", err
	}
	var accepted, overridden []string
	for _, r := range rows {
		switch r.Outcome {
		case store.PromptOutcomeAcceptedExact, store.PromptOutcomeAcceptedEdited:
			if len(accepted) < 3 {
				text := r.ActualText
				if text == "" {
					text = r.SuggestedText
				}
				if text = clipRunes(cleanOneLine(text), 70); text != "" {
					accepted = append(accepted, text)
				}
			}
		case store.PromptOutcomeOverridden:
			if len(overridden) < 2 && r.ActualText != "" {
				if text := clipRunes(cleanOneLine(r.ActualText), 70); text != "" {
					overridden = append(overridden, text)
				}
			}
		}
		if len(accepted) >= 3 && len(overridden) >= 2 {
			break
		}
	}
	if len(accepted) == 0 && len(overridden) == 0 {
		return "", nil
	}
	var b strings.Builder
	if len(accepted) > 0 {
		b.WriteString("Часто принимает: ")
		b.WriteString(strings.Join(accepted, "; "))
	}
	if len(overridden) > 0 {
		if b.Len() > 0 {
			b.WriteString(". ")
		}
		b.WriteString("Часто пишет сам: ")
		b.WriteString(strings.Join(overridden, "; "))
	}
	return clipRunes(b.String(), maxPreferenceSummaryRune), nil
}
