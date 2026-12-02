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

// machineNotice puts a news of the hub (a request for access, a comment, a mention on a design) into the notices of
// the person's own machines (the design's machine when they have none), for the person it is for, when the hub's own notices are off for them (switch
// hub-notices, the default): the machine's store is what their window reads then. Without it the news reached nobody's
// bell, and the person learned of a request only by opening the design. It reports whether the machine took it.
func machineNotice(ctx context.Context, db *store.DB, px *proxy.Service, hubURL, platform, machineID, email, key, title, text, link string) bool {
	if px == nil || db == nil || machineID == "" || email == "" || key == "" {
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
	took := false
	for _, target := range targets {
		if putOn(ctx, px, hubURL, platform, target, u, body) {
			took = true
		}
	}
	return took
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
