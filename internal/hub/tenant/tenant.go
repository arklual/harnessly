// Package tenant is the one place a request of the hub's API learns whose data it touches. A route is registered
// through a Guard: the guard signs the person in, reads the space of the path, checks the person's place in it and
// only then calls the handler, with the answer in a Ctx. A handler behind a guard never reads the space id from the
// path and cannot forget the check: without it the handler is not called at all.
//
// The package also keeps the inventory of every route of the hub (routes.go): where each takes its tenant from and
// which check guards it. A test fails when a route is registered and the inventory does not name it.
package tenant

import (
	"context"
	"net/http"

	"github.com/ly-solutions/harnessly/internal/hub/auth"
	"github.com/ly-solutions/harnessly/internal/hub/httpx"
	"github.com/ly-solutions/harnessly/internal/hub/store"
)

// SpaceParam is the name of the path wildcard that carries a space id.
const SpaceParam = "spaceId"

// Level is what a route asks of the person in the space.
type Level int

const (
	// Member lets in everyone who has a place in the space (or manages it from above).
	Member Level = iota
	// Owner lets in only those who may manage the space.
	Owner
)

// Ctx is what a guarded handler knows about the request: who asks, which space, and their role in it.
type Ctx struct {
	Person  *auth.Principal
	SpaceID string
	// Role is the person's role in the space (store.RoleOwner or store.RoleMember).
	Role string
}

// Spaces answers the two questions a guard asks; *spaces.Service does.
type Spaces interface {
	// Access is the person's role in the space, or the refusal a person outside it gets.
	Access(ctx context.Context, userID, spaceID string) (string, error)
	// Owner refuses everyone who may not manage the space.
	Owner(ctx context.Context, userID, spaceID string) error
}

// Authenticator finds the signed-in person of a request (nil when nobody is signed in); *auth.Service does.
type Authenticator interface {
	Authenticate(r *http.Request) (*auth.Principal, error)
}

// Guard makes handlers that run only for a person with a place in the space of the path.
type Guard struct {
	Auth   Authenticator
	Spaces Spaces
}

// Handler is a handler behind a guard.
type Handler func(w http.ResponseWriter, r *http.Request, t *Ctx) error

type ctxKey struct{}

// From is the tenant of a request that came through a guard.
func From(ctx context.Context) (*Ctx, bool) {
	t, ok := ctx.Value(ctxKey{}).(*Ctx)
	return t, ok
}

// Space guards a route whose pattern has {spaceId}: the person must be signed in and have the asked place in that
// space. The refusals are the ones the checks give everywhere else: 401 without a session, 403 outside the space.
func (g Guard) Space(level Level, h Handler) httpx.Handler {
	return func(w http.ResponseWriter, r *http.Request) error {
		p, err := g.Auth.Authenticate(r)
		if err != nil {
			return err
		}
		if p == nil {
			return httpx.ErrUnauthenticated
		}
		t := &Ctx{Person: p, SpaceID: r.PathValue(SpaceParam)}
		if t.SpaceID == "" {
			return httpx.ErrForbidden
		}
		ctx := r.Context()
		if level == Owner {
			if err := g.Spaces.Owner(ctx, p.User.ID, t.SpaceID); err != nil {
				return err
			}
			t.Role = store.RoleOwner
		} else {
			role, err := g.Spaces.Access(ctx, p.User.ID, t.SpaceID)
			if err != nil {
				return err
			}
			t.Role = role
		}
		return h(w, r.WithContext(context.WithValue(ctx, ctxKey{}, t)), t)
	}
}
