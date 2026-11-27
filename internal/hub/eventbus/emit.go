package eventbus

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/ly-solutions/harnessly/internal/hub/auth"
	"github.com/ly-solutions/harnessly/internal/hub/httpx"
	"github.com/ly-solutions/harnessly/internal/hub/ratelimit"
)

// POST /events (HRN-1818, docs/hub/event-bus.md, «Свой триггер по API»): a person's own system — their code, their
// queue, a bank's service inside its perimeter — writes an event to the journal by itself, with a personal token of
// the scope events:emit. The event is the token's person's, it came via sdk, its source is "api:<name>": it never
// passes for a connector's or a webhook's. Like every event of the journal it carries no text: a title is taken and
// dropped, the facts are short strings for the rules. The same id of the same source a second time is answered 200
// with the event already written. Everything here is the hub's own: no outside service is asked.

// Limits of POST /events.
var (
	// EmitBody bounds the body of one event.
	EmitBody int64 = 64 << 10
	// EmitPerMinute is how many events one token may send in a minute; then 429 with Retry-After.
	EmitPerMinute = 120
)

const emitIDMax = 200

var (
	errEmitAuth  = httpx.New(http.StatusUnauthorized, "unauthenticated", "Нужен токен")
	errEmitScope = httpx.New(http.StatusForbidden, "forbidden", "Нет доступа")
)

// emitBody is the envelope a system sends.
type emitBody struct {
	ID         string         `json:"id"`
	Type       string         `json:"type"`
	Source     string         `json:"source"`
	OccurredAt string         `json:"occurred_at"`
	Facts      map[string]any `json:"facts"`
	Title      string         `json:"title"` // taken and dropped: the journal keeps no text
	URL        string         `json:"url"`
	Actor      string         `json:"actor"`
	Thread     string         `json:"thread"`
}

// Emitted is told of each new event sent by API, after it is journaled: the hub's rules match it there
// (automations). It gives how many rules queued a run.
type Emitted func(ctx context.Context, e Event) int

// OnEmit sets who is told of events sent by API.
func (b *Bus) OnEmit(fn Emitted) {
	b.mu.Lock()
	b.emitted = fn
	b.mu.Unlock()
}

// emitter is the handler of POST /events: a personal token only, never a session, and only one that may emit.
func (b *Bus) emitter(a *auth.Service) http.Handler {
	return httpx.Handler(func(w http.ResponseWriter, r *http.Request) error {
		pr, err := a.TokenPrincipal(r)
		if err != nil {
			return err
		}
		if pr == nil || pr.Token == nil {
			// A wrong token costs a lookup: an address that keeps guessing is slowed down.
			if ok, wait := b.lim.Allow("emit-bad:"+ratelimit.IPKey(a.ClientIP(r)), 60, time.Minute); !ok {
				return httpx.RateLimited(ratelimit.RetrySeconds(wait))
			}
			return errEmitAuth
		}
		if !pr.Can(auth.ScopeEventsEmit) {
			return errEmitScope
		}
		if ok, wait := b.lim.Allow("emit:"+pr.Token.ID, EmitPerMinute, time.Minute); !ok {
			return httpx.RateLimited(ratelimit.RetrySeconds(wait))
		}
		return b.emit(w, r, pr)
	})
}

func (b *Bus) emit(w http.ResponseWriter, r *http.Request, pr *auth.Principal) error {
	ctx := r.Context()
	raw, err := io.ReadAll(http.MaxBytesReader(w, r.Body, EmitBody))
	if err != nil {
		var tooBig *http.MaxBytesError
		if errors.As(err, &tooBig) {
			return httpx.New(http.StatusRequestEntityTooLarge, "too_large", fmt.Sprintf("Событие больше %d КиБ", EmitBody>>10))
		}
		return httpx.New(http.StatusBadRequest, "invalid_request", "Не удалось прочитать запрос")
	}
	var in emitBody
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&in); err != nil {
		return invalidFields("invalid_request", "Событие не принято", []FieldError{{"body", jsonProblem(err)}})
	}
	e, errs := in.event(pr.User.ID, b.now())
	if len(errs) > 0 {
		return invalidFields("invalid_request", "Событие не принято", errs)
	}
	schema, err := b.schemaOf(ctx, e.Owner, e.Source, e.Type)
	if err != nil {
		return err
	}
	if errs := schema.Check(e.Facts); len(errs) > 0 {
		return invalidFields("invalid_facts", "Факты не подходят под схему типа", errs)
	}
	got, dup, err := b.Append(ctx, e)
	switch {
	case errors.Is(err, ErrOff):
		httpx.WriteJSON(w, http.StatusAccepted, map[string]any{"state": "off"})
		return nil
	case errors.Is(err, ErrInvalid):
		return httpx.New(http.StatusBadRequest, "invalid_request", err.Error())
	case err != nil:
		return err
	case dup:
		httpx.WriteJSON(w, http.StatusOK, map[string]any{"state": "duplicate", "id": got.ID, "seq": got.Seq})
		return nil
	}
	b.mu.RLock()
	fn := b.emitted
	b.mu.RUnlock()
	matched := 0
	if fn != nil {
		matched = fn(ctx, got)
	}
	httpx.WriteJSON(w, http.StatusCreated, map[string]any{"state": "created", "id": got.ID, "seq": got.Seq, "rules": matched})
	return nil
}

// event checks what a system sent and makes the envelope of it, for the owner of the token.
func (in emitBody) event(owner string, now time.Time) (Event, []FieldError) {
	var errs []FieldError
	in.ID, in.Type, in.Source = strings.TrimSpace(in.ID), strings.TrimSpace(in.Type), strings.TrimSpace(in.Source)
	if in.ID == "" || len(in.ID) > emitIDMax || strings.IndexFunc(in.ID, unicode.IsControl) >= 0 || !utf8.ValidString(in.ID) {
		errs = append(errs, FieldError{"id", fmt.Sprintf("обязателен: id события у вас, до %d байт, по нему повтор не задваивается", emitIDMax)})
	}
	errs = append(errs, validAPIKind(in.Source, in.Type)...)
	e := Event{Owner: owner, Type: in.Type, Source: in.Source, Ext: in.ID, Via: []string{ViaSDK}}
	if in.OccurredAt != "" {
		at, err := time.Parse(time.RFC3339, in.OccurredAt)
		switch {
		case err != nil:
			errs = append(errs, FieldError{"occurred_at", "время RFC 3339, например 2026-11-27T10:00:00Z"})
		case at.After(now.Add(24 * time.Hour)):
			errs = append(errs, FieldError{"occurred_at", "больше суток в будущем"})
		default:
			e.At = at
		}
	}
	if in.URL != "" {
		if u, err := url.Parse(in.URL); err != nil || (u.Scheme != "https" && u.Scheme != "http") || u.Host == "" || len(in.URL) > urlMax {
			errs = append(errs, FieldError{"url", fmt.Sprintf("адрес http(s), до %d символов", urlMax)})
		} else {
			e.URL = in.URL
		}
	}
	if utf8.RuneCountInString(in.Actor) > actorMax {
		errs = append(errs, FieldError{"actor", fmt.Sprintf("до %d символов", actorMax)})
	}
	if len(in.Thread) > threadMax {
		errs = append(errs, FieldError{"thread", fmt.Sprintf("до %d байт", threadMax)})
	}
	e.Actor, e.Thread = strings.TrimSpace(in.Actor), strings.TrimSpace(in.Thread)
	if len(in.Facts) > factsMax {
		errs = append(errs, FieldError{"facts", fmt.Sprintf("не больше %d фактов", factsMax)})
	}
	e.Facts = map[string]string{}
	for _, k := range sortedKeys(in.Facts) {
		f := "facts." + k
		if len(k) > factKey || !factRe.MatchString(k) {
			errs = append(errs, FieldError{f, "имя факта: латиница, цифры и _, с буквы, до 40 символов"})
			continue
		}
		v, ok := in.Facts[k].(string)
		if !ok {
			errs = append(errs, FieldError{f, "факт — строка: число или да/нет пишите строкой"})
			continue
		}
		if utf8.RuneCountInString(v) > factMax {
			errs = append(errs, FieldError{f, fmt.Sprintf("до %d символов: текст в хаб не кладётся", factMax)})
			continue
		}
		e.Facts[k] = v
	}
	return e, errs
}

// jsonProblem says what is wrong with a body in words a sender understands.
func jsonProblem(err error) string {
	msg := err.Error()
	if f, ok := strings.CutPrefix(msg, "json: unknown field "); ok {
		return "лишнее поле " + f + ": конверт — id, type, source, occurred_at, facts, title, url, actor, thread; текст в хаб не кладётся"
	}
	var te *json.UnmarshalTypeError
	if errors.As(err, &te) {
		return fmt.Sprintf("поле %s: не тот тип (%s)", te.Field, te.Value)
	}
	return "некорректный JSON"
}

// issueToken is POST /events/tokens {name}: the signed-in person gets a token that only emits events, shown once.
func (b *Bus) issueToken(a *auth.Service) func(w http.ResponseWriter, r *http.Request, pr *auth.Principal) error {
	return func(w http.ResponseWriter, r *http.Request, pr *auth.Principal) error {
		if pr.Token != nil {
			return errScope
		}
		if ok, wait := b.lim.Allow("emit-token:"+pr.User.ID, 20, time.Hour); !ok {
			return httpx.RateLimited(ratelimit.RetrySeconds(wait))
		}
		var in struct {
			Name string `json:"name"`
		}
		if err := httpx.Decode(r, &in); err != nil {
			return err
		}
		token, t, err := a.IssueEmitToken(r, pr, in.Name)
		if err != nil {
			return err
		}
		w.Header().Set("Cache-Control", "no-store")
		httpx.WriteJSON(w, http.StatusCreated, map[string]any{
			"token": token, "id": t.ID, "name": t.Client, "scopes": []string{auth.ScopeEventsEmit}, "expiresAt": httpx.Time(t.ExpiresAt),
		})
		return nil
	}
}
