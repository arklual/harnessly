package proxy

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/ly-solutions/harnessly/internal/hub/httpx"
	"github.com/ly-solutions/harnessly/internal/hub/store"
	"github.com/ly-solutions/harnessly/internal/safego"
)

// Hub-cached machine settings bundle (HRN-1874): serves a machine's full settings view
// (agent settings, external API providers, background tasks, runtime settings, machine checks,
// update info, design engine) in one hub round-trip from machine_cards.settings_bundle so
// opening Settings never waits on the remote machine or pops sections in one by one.
// When the cached copy is older than bundleFresh, it is served at once and refreshed in the
// background; mutations write through by refreshing the hub snapshot right after.

const (
	bundleFresh     = 30 * time.Second
	bundleWarmAfter = 5 * time.Minute
	bundleWait      = 3 * time.Second
	maxBundlePart   = 512 << 10
	maxBundleBytes  = 2 << 20
)

var bundleAgents = []string{"claude", "codex", "antigravity"}

// SettingsBundle is the single hub payload for a machine's Settings screen.
type SettingsBundle struct {
	MachineID       string                     `json:"machineId"`
	UpdatedAt       int64                      `json:"updatedAt"`
	Cached          bool                       `json:"cached"`
	Agents          map[string]json.RawMessage `json:"agents,omitempty"`
	RuntimeSettings json.RawMessage            `json:"runtimeSettings,omitempty"`
	ExtProviders    json.RawMessage            `json:"extProviders,omitempty"`
	Smart           json.RawMessage            `json:"smart,omitempty"`
	Checks          json.RawMessage            `json:"checks,omitempty"`
	Update          json.RawMessage            `json:"update,omitempty"`
	DesignEngine    json.RawMessage            `json:"designEngine,omitempty"`
}

func (s *Service) readSettingsBundle(ctx context.Context, id string) (SettingsBundle, int64, bool) {
	var raw, runtimeRaw sql.NullString
	var at, runtimeAt sql.NullInt64
	err := s.db.QueryRow(ctx,
		`SELECT settings_bundle, settings_bundle_at, settings, settings_at FROM machine_cards WHERE machine_id = ?`,
		id).Scan(&raw, &at, &runtimeRaw, &runtimeAt)
	if err != nil {
		return SettingsBundle{MachineID: id}, 0, false
	}
	var b SettingsBundle
	hasBundle := false
	if raw.Valid && strings.TrimSpace(raw.String) != "" {
		if json.Unmarshal([]byte(raw.String), &b) == nil {
			hasBundle = true
		}
	}
	b.MachineID = id
	if at.Valid {
		b.UpdatedAt = at.Int64
	}
	if runtimeRaw.Valid && strings.TrimSpace(runtimeRaw.String) != "" {
		if len(b.RuntimeSettings) == 0 || (runtimeAt.Valid && runtimeAt.Int64 > b.UpdatedAt) {
			b.RuntimeSettings = json.RawMessage(runtimeRaw.String)
		}
	}
	return b, b.UpdatedAt, hasBundle
}

func (s *Service) saveSettingsBundle(ctx context.Context, id string, b SettingsBundle) {
	b.MachineID = id
	b.Cached = false
	if b.UpdatedAt == 0 {
		b.UpdatedAt = store.Ms(s.now())
	}
	raw, err := json.Marshal(b)
	if err != nil || len(raw) > maxBundleBytes {
		return
	}
	if _, err := s.db.Exec(context.WithoutCancel(ctx), `INSERT INTO machine_cards (machine_id, settings_bundle, settings_bundle_at) VALUES (?, ?, ?)
		ON CONFLICT (machine_id) DO UPDATE SET settings_bundle = excluded.settings_bundle, settings_bundle_at = excluded.settings_bundle_at`,
		id, string(raw), b.UpdatedAt); err != nil && !errors.Is(err, context.Canceled) {
		s.log.Warn("machine cards: settings bundle not kept", "machine", id, "err", err)
	}
}

func (s *Service) fetchBundleJSON(ctx context.Context, host string, u store.User, m store.Machine, path string) json.RawMessage {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, path, nil)
	if err != nil {
		return nil
	}
	req.Host = host
	req.RemoteAddr = "127.0.0.1:0"
	req.Header.Set("Accept", "application/json")
	rec := &pageRecorder{header: http.Header{}, status: http.StatusOK}
	s.forward(rec, req, u, m)
	if ctx.Err() != nil || rec.status != http.StatusOK || rec.body.Len() == 0 || rec.body.Len() > maxBundlePart {
		return nil
	}
	var compact bytes.Buffer
	if err := json.Compact(&compact, rec.body.Bytes()); err != nil {
		return nil
	}
	return json.RawMessage(compact.Bytes())
}

func (s *Service) fetchAndSaveSettingsBundle(ctx context.Context, host string, u store.User, m store.Machine, base SettingsBundle) SettingsBundle {
	fctx, cancel := context.WithTimeout(ctx, bundleWait)
	defer cancel()

	prefix := "/api/platform"
	probeReq, err := http.NewRequestWithContext(fctx, http.MethodGet, "/", nil)
	if err == nil {
		probeReq.Host = host
		probeReq.RemoteAddr = "127.0.0.1:0"
		if got, ok := s.machineSettings(probeReq, u, m); ok && got.platformAPI != "" {
			prefix = got.platformAPI
		}
	}

	out := base
	out.MachineID = m.ID
	agents := make(map[string]json.RawMessage, len(bundleAgents))
	for k, v := range base.Agents {
		agents[k] = v
	}

	var mu sync.Mutex
	var wg sync.WaitGroup
	gotAny := false

	run := func(path string, apply func(json.RawMessage)) {
		wg.Add(1)
		go func() {
			defer wg.Done()
			raw := s.fetchBundleJSON(fctx, host, u, m, path)
			if len(raw) == 0 {
				return
			}
			mu.Lock()
			apply(raw)
			gotAny = true
			mu.Unlock()
		}()
	}

	for _, name := range bundleAgents {
		agent := name
		run("/api/v2/agent-settings/"+agent, func(raw json.RawMessage) {
			agents[agent] = raw
		})
	}
	run("/api/v2/runtime-settings?caps="+cardCaps, func(raw json.RawMessage) {
		out.RuntimeSettings = raw
	})
	run(workspaceBase+prefix+"/ext-providers", func(raw json.RawMessage) {
		out.ExtProviders = raw
	})
	run(workspaceBase+prefix+"/background-tasks", func(raw json.RawMessage) {
		out.Smart = raw
	})
	run(workspaceBase+prefix+"/machine/checks", func(raw json.RawMessage) {
		out.Checks = raw
	})
	run(workspaceBase+prefix+"/update", func(raw json.RawMessage) {
		out.Update = raw
	})
	run(workspaceBase+prefix+"/design/engine", func(raw json.RawMessage) {
		out.DesignEngine = raw
	})

	wg.Wait()

	if len(agents) > 0 {
		out.Agents = agents
	}
	if gotAny {
		out.UpdatedAt = store.Ms(s.now())
		s.saveSettingsBundle(ctx, m.ID, out)
	}
	return out
}

func (s *Service) triggerBundleRefresh(host string, u store.User, m store.Machine, force bool) {
	if s.reg.Get(m.ID) == nil {
		return
	}
	now := s.now()
	s.mu.Lock()
	if !force {
		if last, ok := s.bundleRefresh[m.ID]; ok && now.Before(last.Add(bundleFresh)) {
			s.mu.Unlock()
			return
		}
	}
	if len(s.bundleRefresh) >= maxAuthz {
		s.bundleRefresh = map[string]time.Time{}
	}
	s.bundleRefresh[m.ID] = now
	s.mu.Unlock()

	safego.Go("proxy refreshSettingsBundle", func() {
		ctx, cancel := context.WithTimeout(context.Background(), bundleWait+time.Second)
		defer cancel()
		base, _, _ := s.readSettingsBundle(ctx, m.ID)
		s.fetchAndSaveSettingsBundle(ctx, host, u, m, base)
	})
}

func (s *Service) maybeWarmSettingsBundle(host string, u store.User, m store.Machine) {
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	_, at, has := s.readSettingsBundle(ctx, m.ID)
	if has && s.now().UnixMilli()-at < bundleWarmAfter.Milliseconds() {
		return
	}
	s.triggerBundleRefresh(host, u, m, false)
}

func isSettingsMutationPath(p string) bool {
	return strings.Contains(p, "/agent-settings/") ||
		strings.Contains(p, "/runtime-settings") ||
		strings.Contains(p, "/ext-providers") ||
		strings.Contains(p, "/background-tasks") ||
		strings.Contains(p, "/machine/checks") ||
		strings.Contains(p, "/update") ||
		strings.Contains(p, "/design/engine")
}

// noteSettingsMutation refreshes the hub's cached settings bundle right after a write
// succeeds against a machine so the next read from any browser sees the new state at once.
func (s *Service) noteSettingsMutation(r *http.Request, u store.User, m store.Machine) {
	switch r.Method {
	case http.MethodPost, http.MethodPut, http.MethodPatch, http.MethodDelete:
		if isSettingsMutationPath(r.URL.Path) {
			s.triggerBundleRefresh(r.Host, u, m, true)
		}
	}
}

func (s *Service) serveSettingsBundle(w http.ResponseWriter, r *http.Request, u store.User, onHub bool) {
	id := r.URL.Query().Get("machine")
	if !machineID.MatchString(id) {
		httpx.WriteError(w, r, httpx.ErrNotFound)
		return
	}
	m, err := s.admit(r.Context(), u.ID, id)
	if err == nil && onHub {
		err = s.trustedOnHub(r.Context(), m)
	}
	if err != nil {
		s.fail(w, r, err)
		return
	}
	sp, err := s.db.S().SpaceByID(r.Context(), m.SpaceID)
	if err != nil || !s.fleetOn(r.Context(), sp) {
		httpx.WriteError(w, r, httpx.ErrNotFound)
		return
	}

	refresh := r.URL.Query().Get("refresh") == "1"
	bundle, at, has := s.readSettingsBundle(r.Context(), m.ID)
	if has && !refresh {
		bundle.Cached = true
		if s.now().UnixMilli()-at >= bundleFresh.Milliseconds() {
			s.triggerBundleRefresh(r.Host, u, m, false)
		}
		w.Header().Set("Cache-Control", "no-store")
		httpx.WriteJSON(w, http.StatusOK, bundle)
		return
	}

	if s.reg.Get(m.ID) != nil {
		bundle = s.fetchAndSaveSettingsBundle(r.Context(), r.Host, u, m, bundle)
	}
	w.Header().Set("Cache-Control", "no-store")
	httpx.WriteJSON(w, http.StatusOK, bundle)
}
