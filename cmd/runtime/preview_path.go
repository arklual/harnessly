package main

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/ly-solutions/harnessly/internal/agent"
	"github.com/ly-solutions/harnessly/internal/locale"
)

// The preview by path (docs/superpowers/specs/2026-11-05-preview-path-mode-design.md): where a deployment has one host,
// one certificate and port 443 and nothing else (a company's load balancer), a slot cannot have an origin of its own.
// It lives under <appBase>/__pv/<slot>/ of the page's own origin instead, and the slot's answers carry a CSP sandbox
// without allow-same-origin: the previewed page runs on an opaque origin, so it sees neither the page's cookies nor its
// storage, and every request it makes is cross-site, which carries no Lax session and which guard refuses.

const (
	previewPathSegment = "/__pv/"
	// previewSandbox is everything a page of a dev server may need but the page's origin.
	previewSandbox = "sandbox allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads allow-pointer-lock"
	// previewReloadMessage is what a previewed frame that reloaded past its prefix tells the pane.
	previewReloadMessage = "hl-preview-reload"
)

// previewModeSetting is RUNTIME_PREVIEW_MODE: auto (default), ports, origins or path.
func previewModeSetting() string {
	switch m := strings.ToLower(strings.TrimSpace(os.Getenv("RUNTIME_PREVIEW_MODE"))); m {
	case "ports", "origins", "path":
		return m
	}
	return "auto"
}

// pathOnlySlots are slots without listeners: the preview by path only.
func pathOnlySlots() *previewSlots {
	return &previewSlots{spent: map[string]int64{}, mode: "path"}
}

// usesPath says whether a preview opened from app goes by path: forced, no listeners to give out, or an https page
// without public origins for the slots (which a page cannot frame over plain http).
func (s *previewSlots) usesPath(app *url.URL) bool {
	switch {
	case s.mode == "path" || len(s.listeners) == 0 && s.ports == nil:
		return true
	case s.mode == "ports" || s.mode == "origins" || s.public != nil:
		return false
	}
	return app.Scheme != "http"
}

// pathPrefix is the slot's prefix on the page's origin: <appBase>/__pv/<slot>-<key>. The key is new with every open
// and known only to the pane and the page it shows: the slot's cookie is SameSite=None, which a browser sends from any
// site's sandboxed frame too, so a page elsewhere must not be able to name the slot's address and read its answers.
func pathPrefix(slot int, key string) string {
	return appBase() + previewPathSegment + strconv.Itoa(slot) + "-" + key
}

// newPathKey is a slot address's key: 128 random bits, lower-case hex.
func newPathKey() string {
	b := make([]byte, 16)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

var pathKeyRe = regexp.MustCompile(`^[0-9a-f]{32}$`)

// prefixOf is the path of a slot origin that has one ("" for an origin of its own).
func prefixOf(slotOrigin string) string {
	u, err := url.Parse(slotOrigin)
	if err != nil {
		return ""
	}
	return strings.TrimRight(u.Path, "/")
}

// originOnly is scheme://host of a slot origin, with or without its path.
func originOnly(slotOrigin string) string {
	u, err := url.Parse(slotOrigin)
	if err != nil {
		return slotOrigin
	}
	return u.Scheme + "://" + u.Host
}

// pathSlotCookie names a slot's cookie by path. Not __Host-: that prefix wants Path=/, and this cookie stays under the
// slot's prefix, so no other path of the page's origin ever receives it.
func pathSlotCookie(slot int, secure bool) string {
	name := previewCookieName + "pv" + strconv.Itoa(slot)
	if secure {
		return "__Secure-" + name
	}
	return name
}

// splitPreviewPath is the slot, its address key and the rest of a path under <appBase>/__pv/: slot 0 when the path is
// not one, -1 when it is a malformed one.
func splitPreviewPath(path string) (int, string, string) {
	rest, ok := strings.CutPrefix(path, appBase()+previewPathSegment)
	if !ok {
		return 0, "", ""
	}
	head, tail := rest, ""
	if i := strings.IndexByte(rest, '/'); i >= 0 {
		head, tail = rest[:i], rest[i:]
	}
	digit, key, _ := strings.Cut(head, "-")
	n, err := strconv.Atoi(digit)
	if err != nil || len(digit) != 1 || n < 1 || n > previewSlotCount || !pathKeyRe.MatchString(key) {
		return -1, "", ""
	}
	if tail == "" {
		tail = "/"
	}
	return n, key, tail
}

type previewPathKey struct{}

// samePathPrefix: the request came under the slot origin's own prefix.
func samePathPrefix(r *http.Request, slotOrigin string) bool {
	asked, ok := pathRequest(r)
	return ok && asked == prefixOf(slotOrigin)
}

// pathRequest says whether the request reached a slot by path (mount put the prefix in its context).
func pathRequest(r *http.Request) (string, bool) {
	p, ok := r.Context().Value(previewPathKey{}).(string)
	return p, ok
}

// mount puts the slots by path in front of the page: <appBase>/__pv/<n>/… goes to the slot with the prefix taken off,
// a previewed frame that reloaded past its prefix gets the page that asks the pane to reopen it, and everything else
// passes guard.
func (s *previewSlots) mount(next http.Handler) http.Handler {
	if s == nil {
		return next
	}
	guarded := s.guard(next)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		slot, key, tail := splitPreviewPath(r.URL.Path)
		if slot == 0 {
			if previewReloadNavigation(r) {
				previewReloadPage(w, r)
				return
			}
			guarded.ServeHTTP(w, r)
			return
		}
		if slot < 0 || slot > previewPortSlots {
			previewDeny(w, 404, locale.Pick("Not found", "Не найдено"))
			return
		}
		prefix := pathPrefix(slot, key)
		out := r.Clone(context.WithValue(r.Context(), previewPathKey{}, prefix))
		u := *r.URL
		u.Path = tail
		u.RawPath = ""
		if raw, ok := strings.CutPrefix(r.URL.RawPath, prefix); ok {
			u.RawPath = raw
		}
		out.URL = &u
		out.RequestURI = u.RequestURI()
		s.handle(slot, true).ServeHTTP(w, out)
	})
}

// previewReloadNavigation: a frame navigating to a page of the origin from a cross-site context. The runtime's own pages
// are framed only by themselves (frame-ancestors 'self'), so this is a previewed page that reloaded or followed a link
// past its prefix (the bridge gave it the path without the prefix).
func previewReloadNavigation(r *http.Request) bool {
	return (r.Method == http.MethodGet || r.Method == http.MethodHead) && r.Header.Get("Sec-Fetch-Dest") == "iframe" &&
		r.Header.Get("Sec-Fetch-Site") == "cross-site"
}

// previewReloadPage asks the pane to open the path again in the frame's slot. It holds nothing of the runtime.
func previewReloadPage(w http.ResponseWriter, r *http.Request) {
	h := w.Header()
	h.Set("Content-Type", "text/html; charset=utf-8")
	h.Set("Cache-Control", "no-store")
	h.Set("Content-Security-Policy", "default-src 'none'; script-src 'unsafe-inline'; "+previewSandbox)
	h.Set("Referrer-Policy", "no-referrer")
	w.WriteHeader(http.StatusOK)
	if r.Method == http.MethodHead {
		return
	}
	path, _ := json.Marshal(r.URL.RequestURI())
	_, _ = w.Write([]byte(`<!doctype html><meta charset="utf-8"><script>parent.postMessage({type:"` + previewReloadMessage +
		`",path:` + string(path) + `},"*")</script>`))
}

// opaqueRequest: a request from an opaque origin (a previewed page by path) or a cross-site one that is not a page
// navigation. guard refuses them on every path of the page.
func opaqueRequest(r *http.Request) bool {
	if r.Header.Get("Origin") == "null" {
		return true
	}
	return r.Header.Get("Sec-Fetch-Site") == "cross-site" && r.Header.Get("Sec-Fetch-Mode") != "navigate"
}

// pathSlotHeaders are what a slot by path adds to every answer: the sandbox, no referrer, and CORS for the opaque
// origin, whose every request to the page's host is cross-origin (module scripts, fonts, fetch).
func pathSlotHeaders(h http.Header) {
	// What a target says about its origin would be said about the page's: its storage, its transport, its workers.
	for _, name := range pathOriginHeaders {
		h.Del(name)
	}
	h.Add("Content-Security-Policy", previewSandbox)
	h.Set("Referrer-Policy", "no-referrer")
	h.Set("Access-Control-Allow-Origin", "null")
	h.Set("Access-Control-Allow-Credentials", "true")
	h.Add("Vary", "Origin")
}

// pathOriginHeaders are a target's answer headers that act on the whole origin (HSTS, Clear-Site-Data and the like):
// by path that origin is the page's own.
var pathOriginHeaders = []string{"Clear-Site-Data", "Strict-Transport-Security", "Service-Worker-Allowed", "Origin-Agent-Cluster",
	"Cross-Origin-Opener-Policy", "Cross-Origin-Embedder-Policy", "Cross-Origin-Resource-Policy", "Alt-Svc", "NEL", "Report-To",
	"Reporting-Endpoints", "Set-Login", "Supports-Loading-Mode", "Accept-CH", "Critical-CH", "Speculation-Rules", "No-Vary-Search",
	"Access-Control-Allow-Origin", "Access-Control-Allow-Credentials", "Access-Control-Allow-Methods", "Access-Control-Allow-Headers",
	"Access-Control-Expose-Headers", "Access-Control-Max-Age", "Access-Control-Allow-Private-Network"}

// pathPreflight answers a CORS preflight of a slot by path itself: on localhost the page and its server were one
// origin and the server never saw one.
func pathPreflight(w http.ResponseWriter, r *http.Request) bool {
	if r.Method != http.MethodOptions || r.Header.Get("Access-Control-Request-Method") == "" {
		return false
	}
	h := w.Header()
	pathSlotHeaders(h)
	h.Set("Access-Control-Allow-Methods", r.Header.Get("Access-Control-Request-Method"))
	if asked := r.Header.Get("Access-Control-Request-Headers"); asked != "" {
		h.Set("Access-Control-Allow-Headers", asked)
	}
	h.Set("Access-Control-Max-Age", "600")
	h.Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusNoContent)
	return true
}

// enterByPath is enter for a slot by path: the slot's cookie lives under its prefix, and nothing is cleared, because the
// slot's "origin" is the page's own and Clear-Site-Data would wipe the page's storage with it.
func (s *previewSlots) enterByPath(w http.ResponseWriter, ticket, previous *previewSession, path string, secret []byte) {
	if previous != nil && previous.sub == ticket.sub && ticket.sub != "user" && previous.target == ticket.target {
		for _, app := range previous.framers() {
			if app != ticket.app && !slices.Contains(ticket.apps, app) && len(ticket.apps) < previewAppsKept {
				ticket.apps = append(ticket.apps, app)
			}
		}
	}
	prefix := prefixOf(ticket.origin)
	// The previewed page is an opaque origin, so every load of it is cross-site: SameSite=None, which wants Secure
	// (browsers keep it on loopback http too). Not partitioned: the enter navigation lands in the page's same-site
	// partition while the opaque frame's loads ask for the cross-site one, and would find no cookie there.
	http.SetCookie(w, &http.Cookie{Name: pathSlotCookie(ticket.slot, true),
		Value: agent.SignPayload(secret, previewSlotAudience, ticket.fields(), previewSlotTTL), Path: prefix + "/",
		HttpOnly: true, Secure: true, SameSite: http.SameSiteNoneMode, MaxAge: int(previewSlotTTL / time.Second)})
	h := w.Header()
	h.Set("Location", prefix+path)
	h.Set("Cache-Control", "no-store")
	h.Set("X-Robots-Tag", "noindex, nofollow")
	h.Set("Content-Security-Policy", previewFrameAncestors(ticket.framers()...))
	pathSlotHeaders(h)
	w.WriteHeader(http.StatusFound)
}
