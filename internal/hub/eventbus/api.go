package eventbus

import (
	"errors"
	"net/http"
	"strconv"
	"strings"

	"github.com/ly-solutions/harnessly/internal/hub/auth"
	"github.com/ly-solutions/harnessly/internal/hub/httpx"
)

// The API of the journal, under <platform api>/events (docs/hub/event-bus.md, «API»): a person reads their own events
// and subscriptions; an admin of the hub also reads the deployment's own events (owner "") with ?owner=deployment.

var errNoSub = httpx.New(http.StatusNotFound, "not_found", "Подписка не найдена")

// Mount adds the routes. prefix is the platform API prefix ("/api/platform").
func (b *Bus) Mount(mux *http.ServeMux, prefix string, a *auth.Service) {
	p := strings.TrimRight(prefix, "/") + "/events"
	guard := func(fn func(w http.ResponseWriter, r *http.Request, pr *auth.Principal) error) http.Handler {
		return httpx.Handler(func(w http.ResponseWriter, r *http.Request) error {
			pr, err := a.Authenticate(r)
			if err != nil {
				return err
			}
			if pr == nil {
				return httpx.ErrUnauthenticated
			}
			return fn(w, r, pr)
		})
	}
	mux.Handle("GET "+p, guard(b.listEvents))
	mux.Handle("GET "+p+"/subscriptions", guard(b.listSubs))
	mux.Handle("POST "+p+"/subscriptions/{id}/replay", guard(b.replay))
	mux.Handle("POST "+p+"/subscriptions/{id}/pause", guard(b.pause(true)))
	mux.Handle("POST "+p+"/subscriptions/{id}/resume", guard(b.pause(false)))
}

// owner is whose events a request reads: the person's own, or the deployment's for an admin.
func owner(r *http.Request, pr *auth.Principal) (string, error) {
	if r.URL.Query().Get("owner") == "deployment" {
		if !pr.Admin {
			return "", httpx.ErrForbidden
		}
		return "", nil
	}
	return pr.User.ID, nil
}

// listEvents is GET /events?after=&type=&source=&limit=: a page of the journal; next is the after of the next page.
func (b *Bus) listEvents(w http.ResponseWriter, r *http.Request, pr *auth.Principal) error {
	who, err := owner(r, pr)
	if err != nil {
		return err
	}
	q := r.URL.Query()
	after, _ := strconv.ParseInt(q.Get("after"), 10, 64)
	limit, _ := strconv.Atoi(q.Get("limit"))
	f := Filter{}
	if t := q.Get("type"); t != "" {
		f.Types = strings.Split(t, ",")
	}
	if s := q.Get("source"); s != "" {
		f.Sources = strings.Split(s, ",")
	}
	if err := f.valid(); err != nil {
		return httpx.New(http.StatusBadRequest, "invalid_request", err.Error())
	}
	events, err := b.List(r.Context(), Query{Owner: who, After: after, Limit: limit, Filter: f})
	if err != nil {
		return err
	}
	next := after
	if len(events) > 0 {
		next = events[len(events)-1].Seq
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"events": events, "next": next})
	return nil
}

func (b *Bus) listSubs(w http.ResponseWriter, r *http.Request, pr *auth.Principal) error {
	who, err := owner(r, pr)
	if err != nil {
		return err
	}
	subs, err := b.Subscriptions(r.Context(), who)
	if err != nil {
		return err
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"subscriptions": subs})
	return nil
}

// replay is POST /events/subscriptions/{id}/replay {after}: the subscription reads again after that seq.
func (b *Bus) replay(w http.ResponseWriter, r *http.Request, pr *auth.Principal) error {
	who, err := owner(r, pr)
	if err != nil {
		return err
	}
	var body struct {
		After int64 `json:"after"`
	}
	if err := httpx.Decode(r, &body); err != nil {
		return err
	}
	if err := b.Rewind(r.Context(), who, r.PathValue("id"), body.After); err != nil {
		if errors.Is(err, ErrNoSubscription) {
			return errNoSub
		}
		return err
	}
	w.WriteHeader(http.StatusNoContent)
	return nil
}

func (b *Bus) pause(paused bool) func(w http.ResponseWriter, r *http.Request, pr *auth.Principal) error {
	return func(w http.ResponseWriter, r *http.Request, pr *auth.Principal) error {
		who, err := owner(r, pr)
		if err != nil {
			return err
		}
		if err := b.SetPaused(r.Context(), who, r.PathValue("id"), paused); err != nil {
			if errors.Is(err, ErrNoSubscription) {
				return errNoSub
			}
			return err
		}
		w.WriteHeader(http.StatusNoContent)
		return nil
	}
}
