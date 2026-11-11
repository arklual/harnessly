package efficiency

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"strings"
	"time"

	"github.com/ly-solutions/harnessly/internal/hub/httpx"
	"github.com/ly-solutions/harnessly/internal/hub/store"
	"github.com/ly-solutions/harnessly/internal/hub/tenant"
)

// SourceMarker is the source of the markers in eff_source_facts: a fact per marker, keyed by its dedupe key, so putting the
// same marker again changes nothing. A marker is a dated change of how agents work (a model, a rule, a memory note) that the
// screen draws over the charts.
const SourceMarker = "marker"

var markerKinds = map[string]bool{"model": true, "claude": true, "plugins": true, "memory": true, "rule": true, "eval": true}

// Marker is IEffMarker.
type Marker struct {
	At     string  `json:"at"`
	Kind   string  `json:"kind"`
	Title  string  `json:"title"`
	Detail *string `json:"detail"`
}

type markerData struct {
	Kind   string `json:"kind"`
	Title  string `json:"title"`
	Detail string `json:"detail,omitempty"`
}

// markersBetween reads the markers dated in [from, to), oldest first.
func markersBetween(ctx context.Context, st store.Store, from, to time.Time) ([]Marker, error) {
	facts, err := st.EffFactsBetween(ctx, SourceMarker, from.UnixMilli(), to.UnixMilli())
	if err != nil {
		return nil, err
	}
	out := make([]Marker, 0, len(facts))
	for _, f := range facts {
		var d markerData
		if json.Unmarshal([]byte(f.Data), &d) != nil || !markerKinds[d.Kind] {
			continue
		}
		m := Marker{At: time.UnixMilli(f.At).UTC().Format(time.RFC3339), Kind: d.Kind, Title: d.Title}
		if d.Detail != "" {
			m.Detail = &d.Detail
		}
		out = append(out, m)
	}
	return out, nil
}

// markerIn is one marker of a request. Key makes a repeated request change nothing; without it the day, kind and title do.
type markerIn struct {
	Key    string `json:"key"`
	At     string `json:"at"`
	Kind   string `json:"kind"`
	Title  string `json:"title"`
	Detail string `json:"detail"`
}

const maxMarkers = 500

// markersPut stores markers. Only an administrator of the installation writes them: they are drawn for the whole organization.
func (s *Service) markersPut(w http.ResponseWriter, r *http.Request, t *tenant.Ctx) error {
	if err := s.gate(r, t); err != nil {
		return err
	}
	if !t.Person.Admin {
		return httpx.ErrForbidden
	}
	var req struct {
		Markers []markerIn `json:"markers"`
	}
	if err := httpx.Decode(r, &req); err != nil {
		return err
	}
	if len(req.Markers) == 0 || len(req.Markers) > maxMarkers {
		return httpx.Invalid("markers", "От 1 до 500 отметок")
	}
	now := time.Now()
	if s.Now != nil {
		now = s.Now()
	}
	facts := make([]store.EffFact, 0, len(req.Markers))
	for _, m := range req.Markers {
		at, err := time.Parse(time.RFC3339, m.At)
		if err != nil {
			return httpx.Invalid("at", "Время в виде RFC 3339")
		}
		title := strings.TrimSpace(m.Title)
		if !markerKinds[m.Kind] || title == "" || len(title) > 200 || len(m.Detail) > 1000 {
			return httpx.Invalid("markers", "Вид model, claude, plugins, memory, rule или eval, заголовок до 200 знаков")
		}
		key := m.Key
		if key == "" {
			sum := sha256.Sum256([]byte(at.UTC().Format("2006-01-02") + "\x00" + m.Kind + "\x00" + title))
			key = hex.EncodeToString(sum[:8])
		}
		data, _ := json.Marshal(markerData{Kind: m.Kind, Title: title, Detail: strings.TrimSpace(m.Detail)})
		facts = append(facts, store.EffFact{Source: SourceMarker, Key: key, At: at.UnixMilli(), Data: string(data)})
	}
	if err := s.DB.S().UpsertEffFacts(r.Context(), facts, now.UnixMilli()); err != nil {
		return err
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]int{"stored": len(facts)})
	return nil
}
