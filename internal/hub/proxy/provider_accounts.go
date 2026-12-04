package proxy

import (
	"encoding/json"
	"math"
	"net/http"
	"strings"

	"github.com/ly-solutions/harnessly/internal/hub/httpx"
	"github.com/ly-solutions/harnessly/internal/hub/store"
)

// ProviderAccountWindow is one non-expired usage window reported for a provider account.
type ProviderAccountWindow struct {
	Kind     string  `json:"kind"`
	UsedPct  float64 `json:"usedPct"`
	ResetsAt int64   `json:"resetsAt"`
}

// ProviderAccount describes one usable provider subscription or key available on an admitted machine.
type ProviderAccount struct {
	ID          string                  `json:"id"`
	Provider    string                  `json:"provider"`
	Profile     string                  `json:"profile,omitempty"`
	MachineID   string                  `json:"machineId"`
	MachineName string                  `json:"machineName"`
	Online      bool                    `json:"online"`
	Name        string                  `json:"name"`
	Plan        string                  `json:"plan,omitempty"`
	LeftPct     *int                    `json:"leftPct,omitempty"`
	ResetsAt    *int64                  `json:"resetsAt,omitempty"`
	Windows     []ProviderAccountWindow `json:"windows,omitempty"`
}

type cardAgentEntry struct {
	Provider string `json:"provider"`
	Status   string `json:"status"`
}

type cardUsageWindow struct {
	UsedPct  *float64 `json:"usedPct"`
	ResetsAt *int64   `json:"resetsAt"`
}

type cardUsageProvider struct {
	Plan     string           `json:"plan"`
	FiveHour *cardUsageWindow `json:"fiveHour"`
	SevenDay *cardUsageWindow `json:"sevenDay"`
	Month    *cardUsageWindow `json:"month"`
}

type cardUsageProfile struct {
	cardUsageProvider
	Profile string `json:"profile"`
	Account string `json:"account"`
}

type cardUsageDoc struct {
	Claude      *cardUsageProvider          `json:"claude"`
	Codex       *cardUsageProvider          `json:"codex"`
	Antigravity *cardUsageProvider          `json:"antigravity"`
	Profiles    map[string]cardUsageProfile `json:"profiles"`
}

func formatPlanLabel(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return ""
	}
	lower := strings.ToLower(s)
	switch {
	case strings.Contains(lower, "max"):
		return "Max"
	case strings.Contains(lower, "pro"):
		return "Pro"
	case strings.Contains(lower, "plus"):
		return "Plus"
	case strings.Contains(lower, "team"):
		return "Team"
	case strings.Contains(lower, "enterprise"):
		return "Enterprise"
	default:
		return s
	}
}

func summarizeUsageWindows(p *cardUsageProvider, nowSec int64) (windows []ProviderAccountWindow, leftPct *int, resetsAt *int64) {
	if p == nil {
		return nil, nil, nil
	}
	add := func(kind string, w *cardUsageWindow) {
		if w == nil || w.UsedPct == nil || w.ResetsAt == nil {
			return
		}
		if *w.ResetsAt > 0 && *w.ResetsAt <= nowSec {
			return
		}
		windows = append(windows, ProviderAccountWindow{Kind: kind, UsedPct: *w.UsedPct, ResetsAt: *w.ResetsAt})
	}
	add("five_hour", p.FiveHour)
	add("seven_day", p.SevenDay)
	add("month", p.Month)
	if len(windows) == 0 {
		return nil, nil, nil
	}
	strictest := windows[0]
	for _, w := range windows[1:] {
		if w.UsedPct > strictest.UsedPct {
			strictest = w
		}
	}
	rem := int(math.Round(100 - strictest.UsedPct))
	if rem < 0 {
		rem = 0
	}
	if rem > 100 {
		rem = 100
	}
	r := strictest.ResetsAt
	return windows, &rem, &r
}

func usageForProvider(doc *cardUsageDoc, provider string) *cardUsageProvider {
	if doc == nil {
		return nil
	}
	switch provider {
	case "claude":
		return doc.Claude
	case "codex":
		return doc.Codex
	case "antigravity":
		return doc.Antigravity
	default:
		return nil
	}
}

// serveProviderAccounts serves GET /api/v2/provider-accounts: every provider account the signed-in person can run on
// across their admitted machines, with each account's online state, plan, and remaining subscription limits.
func (s *Service) serveProviderAccounts(w http.ResponseWriter, r *http.Request, u store.User, onHub bool) {
	list, err := s.fleet(r.Context(), u.ID, onHub)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	ids := make([]string, len(list))
	for i, f := range list {
		ids[i] = f.ID
	}
	cards, err := s.cards(r.Context(), ids)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	nowSec := s.now().Unix()
	out := []ProviderAccount{}
	for _, f := range list {
		c := cards[f.ID]
		online := f.Online && !s.cardHangs(f.ID)
		var agents []cardAgentEntry
		if len(c.agents) > 0 {
			_ = json.Unmarshal(c.agents, &agents)
		}
		var usage *cardUsageDoc
		if len(c.usage) > 0 {
			var doc cardUsageDoc
			if json.Unmarshal(c.usage, &doc) == nil {
				usage = &doc
			}
		}
		seen := map[string]bool{}
		for _, a := range agents {
			if a.Status != "ready" || a.Provider == "" || seen[a.Provider] {
				continue
			}
			seen[a.Provider] = true
			pu := usageForProvider(usage, a.Provider)
			wins, left, reset := summarizeUsageWindows(pu, nowSec)
			plan := ""
			if pu != nil {
				plan = formatPlanLabel(pu.Plan)
			}
			out = append(out, ProviderAccount{
				ID:          f.ID,
				Provider:    a.Provider,
				MachineID:   f.ID,
				MachineName: f.Name,
				Online:      online,
				Name:        f.Name,
				Plan:        plan,
				LeftPct:     left,
				ResetsAt:    reset,
				Windows:     wins,
			})
		}
		if usage != nil {
			for key, prof := range usage.Profiles {
				if prof.Profile == "" {
					continue
				}
				wins, left, reset := summarizeUsageWindows(&prof.cardUsageProvider, nowSec)
				name := strings.TrimSpace(prof.Account)
				if name == "" {
					name = f.Name
				}
				out = append(out, ProviderAccount{
					ID:          f.ID + ":" + key,
					Provider:    prof.Profile,
					Profile:     prof.Profile,
					MachineID:   f.ID,
					MachineName: f.Name,
					Online:      online,
					Name:        name,
					Plan:        formatPlanLabel(prof.Plan),
					LeftPct:     left,
					ResetsAt:    reset,
					Windows:     wins,
				})
			}
		}
	}
	w.Header().Set("Cache-Control", "no-store")
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"accounts": out})
}
