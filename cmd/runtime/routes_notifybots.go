package main

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/ly-solutions/harnessly/internal/gate"
	"github.com/ly-solutions/harnessly/internal/locale"
	"github.com/ly-solutions/harnessly/internal/notifybots"
	"github.com/ly-solutions/harnessly/internal/sameorigin"
)

// The Telegram bots for notifications (internal/notifybots). Who may call what:
//
//	GET|POST <platform>/notify-bots, PUT|DELETE <platform>/notify-bots/<id>,
//	POST|DELETE <platform>/notify-bots/<id>/bind, POST <platform>/notify-bots/<id>/test
//	                                              the person's page: a page session (Settings → Notifications)
//	GET /api/cli/notify/bots, POST /api/cli/notify/send
//	                                              an agent of this machine: the cli-token (harnessly notify)
//
// No answer ever carries a token: the page gets whether one is set and its last characters, the agents nothing of it.

const notifyBodyMax = 64 << 10

// notifyTelegramAPI is Telegram's address (RUNTIME_TELEGRAM_API_URL replaces it, for a proxy or a test).
func notifyTelegramAPI() string { return env("RUNTIME_TELEGRAM_API_URL", notifybots.DefaultAPI) }

func newNotifyBots(d deps) *notifybots.Service {
	return &notifybots.Service{
		Store:    notifybots.Open(d.DataDir),
		Telegram: &notifybots.Client{Base: notifyTelegramAPI()},
		Confirm: locale.Pick("✅ This chat is linked to harnessly: agents will write here as the instruction in Settings says.",
			"✅ Чат привязан к harnessly: агенты будут писать сюда, как сказано в инструкции в Настройках."),
	}
}

func notifyJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func readNotifyBody(r *http.Request, out any) bool {
	raw, err := io.ReadAll(io.LimitReader(r.Body, notifyBodyMax+1))
	if err != nil || len(raw) > notifyBodyMax {
		return false
	}
	return json.Unmarshal(raw, out) == nil
}

// notifyRefusal answers an error of the service as {error: <reason>, detail?} with a status that fits it.
func notifyRefusal(w http.ResponseWriter, err error) {
	r := notifybots.RefusalOf(err)
	status := http.StatusBadRequest
	switch r.Reason {
	case notifybots.ReasonNotFound:
		status = http.StatusNotFound
	case notifybots.ReasonDuplicate, notifybots.ReasonAmbiguous:
		status = http.StatusConflict
	case notifybots.ReasonRateLimited:
		status = http.StatusTooManyRequests
	case notifybots.ReasonUnreachable:
		status = http.StatusBadGateway
	case notifybots.ReasonFailed:
		status = http.StatusInternalServerError
	}
	body := map[string]string{"error": r.Reason}
	if r.Detail != "" {
		body["detail"] = r.Detail
	}
	notifyJSON(w, status, body)
}

// notifyTestText is the page's test message.
func notifyTestText(name string) string {
	return locale.Pick("👋 A test from harnessly: «"+name+"» works. Agents will write here as its instruction says.",
		"👋 Проверка из harnessly: бот «"+name+"» работает. Агенты будут писать сюда, как сказано в его инструкции.")
}

func notifyBotRoutes(d deps) []gate.Route {
	svc := newNotifyBots(d)
	base := platformAPI + "/notify-bots"
	under := func(r *http.Request, p string) (string, bool) {
		for _, prefix := range []string{p + "/", "/agents" + p + "/"} {
			if rest, ok := strings.CutPrefix(r.URL.Path, prefix); ok && rest != "" {
				return rest, true
			}
		}
		return "", false
	}
	pageOK := func(w http.ResponseWriter, r *http.Request) bool {
		// The session cookie goes with a request of any site: a page of another origin must not link or send.
		if sameorigin.Refuse(w, r) {
			return false
		}
		if !d.SessionOK(r) {
			notifyJSON(w, http.StatusUnauthorized, map[string]string{"error": "Unauthorized"})
			return false
		}
		return true
	}
	cliOK := func(w http.ResponseWriter, r *http.Request) bool {
		if d.CLI == nil || !d.CLI.OK(r) {
			notifyJSON(w, http.StatusForbidden, map[string]string{"error": "Forbidden"})
			return false
		}
		return true
	}
	badBody := func(w http.ResponseWriter) {
		notifyJSON(w, http.StatusBadRequest, map[string]string{"error": "bad-request"})
	}
	notAllowed := func(w http.ResponseWriter) {
		notifyJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "Method not allowed"})
	}
	telegramCtx := func(r *http.Request) (context.Context, context.CancelFunc) {
		return context.WithTimeout(r.Context(), 20*time.Second)
	}

	list := func(w http.ResponseWriter, r *http.Request) {
		if !pageOK(w, r) {
			return
		}
		switch r.Method {
		case http.MethodGet:
			views, err := svc.Views()
			if err != nil {
				notifyRefusal(w, err)
				return
			}
			notifyJSON(w, http.StatusOK, map[string]any{"bots": views})
		case http.MethodPost:
			var b struct {
				Token       string `json:"token"`
				Name        string `json:"name"`
				Instruction string `json:"instruction"`
			}
			if !readNotifyBody(r, &b) {
				badBody(w)
				return
			}
			ctx, cancel := telegramCtx(r)
			defer cancel()
			v, err := svc.Add(ctx, b.Token, b.Name, b.Instruction)
			if err != nil {
				notifyRefusal(w, err)
				return
			}
			notifyJSON(w, http.StatusOK, map[string]any{"bot": v})
		default:
			notAllowed(w)
		}
	}

	one := func(w http.ResponseWriter, r *http.Request) {
		rest, _ := under(r, base)
		if !pageOK(w, r) {
			return
		}
		id, action, _ := strings.Cut(rest, "/")
		answer := func(v notifybots.View, err error) {
			if err != nil {
				notifyRefusal(w, err)
				return
			}
			notifyJSON(w, http.StatusOK, map[string]any{"bot": v})
		}
		switch {
		case action == "" && r.Method == http.MethodPut:
			var c notifybots.Change
			if !readNotifyBody(r, &c) {
				badBody(w)
				return
			}
			ctx, cancel := telegramCtx(r)
			defer cancel()
			answer(svc.Edit(ctx, id, c))
		case action == "" && r.Method == http.MethodDelete:
			if err := svc.Remove(id); err != nil {
				notifyRefusal(w, err)
				return
			}
			notifyJSON(w, http.StatusOK, map[string]any{"removed": id})
		case action == "bind" && r.Method == http.MethodPost:
			answer(svc.StartBinding(id))
		case action == "bind" && r.Method == http.MethodDelete:
			svc.StopBinding(id)
			answer(svc.ViewOf(id))
		case action == "test" && r.Method == http.MethodPost:
			b, err := svc.Store.Get(id)
			if err != nil {
				notifyRefusal(w, err)
				return
			}
			ctx, cancel := telegramCtx(r)
			defer cancel()
			if _, err := svc.Test(ctx, id, notifyTestText(b.Name)); err != nil {
				notifyRefusal(w, err)
				return
			}
			answer(svc.ViewOf(id))
		case action == "" || action == "bind" || action == "test":
			notAllowed(w)
		default:
			notifyJSON(w, http.StatusNotFound, map[string]string{"error": "not-found"})
		}
	}

	return []gate.Route{
		{Match: func(r *http.Request) bool { return pathIs(r, base) }, Handler: http.HandlerFunc(list)},
		{Match: func(r *http.Request) bool { _, ok := under(r, base); return ok }, Handler: http.HandlerFunc(one)},
		{Match: func(r *http.Request) bool { return pathIs(r, "/api/cli/notify/bots") }, Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if !cliOK(w, r) {
				return
			}
			bots, err := svc.AgentBots()
			if err != nil {
				notifyRefusal(w, err)
				return
			}
			notifyJSON(w, http.StatusOK, map[string]any{"bots": bots})
		})},
		{Match: func(r *http.Request) bool { return pathIs(r, "/api/cli/notify/send") }, Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if !cliOK(w, r) {
				return
			}
			var b struct {
				Bot    string `json:"bot"`
				Text   string `json:"text"`
				Silent bool   `json:"silent"`
			}
			if r.Method != http.MethodPost {
				notAllowed(w)
				return
			}
			if !readNotifyBody(r, &b) {
				badBody(w)
				return
			}
			ctx, cancel := context.WithTimeout(r.Context(), 45*time.Second)
			defer cancel()
			sent, err := svc.Send(ctx, b.Bot, b.Text, b.Silent)
			if err != nil {
				if sent.Messages > 0 {
					r := notifybots.RefusalOf(err)
					notifyJSON(w, http.StatusBadGateway, map[string]any{"error": r.Reason, "detail": "sent " + strconv.Itoa(sent.Messages) + " parts before: " + r.Detail})
					return
				}
				notifyRefusal(w, err)
				return
			}
			notifyJSON(w, http.StatusOK, sent)
		})},
	}
}
