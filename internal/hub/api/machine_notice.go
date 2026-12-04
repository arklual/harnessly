package api

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"time"

	"github.com/ly-solutions/harnessly/internal/hub/proxy"
	"github.com/ly-solutions/harnessly/internal/hub/store"
)

// machineNotice puts a news of the hub (a request for access, a comment, a mention on a design) where the person's
// window reads it, on each of their own machines (the design's machine when they have none in its space): the hub's own
// notices (ring) for a machine where the switch hub-notices is on for them, else the machine's store. The switch is
// turned on per person and machine, so it is asked for the person's machines, never for the machine the news came from:
// a comment written over a teammate's machine rang the owner's bell only where the owner's window does not read it.
// It reports whether any took it.
func machineNotice(ctx context.Context, db *store.DB, px *proxy.Service, hubURL, platform string, hub hubBell, machineID, email, key, title, text, link string) bool {
	if db == nil || machineID == "" || email == "" || key == "" {
		return false
	}
	m, err := db.S().MachineByID(ctx, machineID)
	if err != nil {
		return false
	}
	u, err := db.S().UserByEmail(ctx, strings.ToLower(strings.TrimSpace(email)))
	if err != nil || u.DisabledAt != nil || u.ID == "" {
		return false
	}
	at := time.Now().UnixMilli()
	doc, err := json.Marshal(map[string]any{"key": key, "chatId": "", "kind": "access", "icon": "key-round",
		"title": title, "text": text, "at": at, "link": link})
	if err != nil {
		return false
	}
	body, _ := json.Marshal(map[string]any{"key": key, "chatId": "", "at": at, "doc": json.RawMessage(doc), "from": "hub"})
	if platform == "" {
		platform = "/api/platform"
	}
	// The person's own machines are where their window reads its notices; the design's machine is the owner's, and
	// the one left when the person has none in its space.
	targets, _ := db.S().MachinesByUser(ctx, m.SpaceID, u.ID)
	if len(targets) == 0 {
		targets = []store.Machine{m}
	}
	took, rung := false, false
	for _, target := range targets {
		if hub != nil && hub.Reads(ctx, u.Email, target.ID) {
			// The hub's notices are one list for all the person's machines: one ring is enough.
			if !rung {
				rung = hub.Ring(ctx, target.ID, u.Email, key, title, text, link)
			}
			took = took || rung
			continue
		}
		if px != nil && putOn(ctx, px, hubURL, platform, target, u, body) {
			took = true
		}
	}
	return took
}

// hubBell is the hub's own notices: whether a person's window on a machine reads them, and a news put there.
type hubBell interface {
	Reads(ctx context.Context, email, machineID string) bool
	Ring(ctx context.Context, machineID, email, key, title, text, link string) bool
}

// putOn sends one notice to one machine as the person it is for.
func putOn(ctx context.Context, px *proxy.Service, hubURL, platform string, m store.Machine, u store.User, body []byte) bool {
	cctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(cctx, http.MethodPost, "/m/"+m.ID+strings.TrimRight(platform, "/")+"/notifications/items", bytes.NewReader(body))
	if err != nil {
		return false
	}
	if pu, err := url.Parse(hubURL); err == nil && pu.Host != "" {
		req.Host = pu.Host
	}
	req.RemoteAddr = "127.0.0.1:0"
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	px.ForwardAs(rec, req, u, m)
	return rec.Code >= 200 && rec.Code < 300
}
