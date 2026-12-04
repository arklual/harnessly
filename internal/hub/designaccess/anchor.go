package designaccess

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"regexp"
	"strings"

	"github.com/ly-solutions/harnessly/internal/hub/store"
)

var workspaceInvite = regexp.MustCompile(`^/api/[A-Za-z0-9_-]+/design/access/invites/([A-Za-z0-9_-]{43})/accept$`)

// hubRoute is the path (after /agents) of what the hub answers itself: Sinopia's access, store and people routes. They
// name a space and a project, not a machine (HRN-1464).
var hubRoute = regexp.MustCompile(`^/api/[A-Za-z0-9_-]+(?:/design/(?:access|store)/([a-z0-9][a-z0-9-]{0,62})(?:/.*)?|/design/store-library(?:/changes)?|/design/store-(?:cover|records-check|work-machine)|/docs/people|/access/design/([a-z0-9][a-z0-9-]{0,62})(?:/.*)?|/access/(?:kit(?:/.*)?|me|directory))$`)

// HubRoute says whether rest is a route the hub answers itself, and the project it names ("" when it names none).
func HubRoute(rest string) (project string, ok bool) {
	m := hubRoute.FindStringSubmatch(rest)
	if m == nil {
		return "", false
	}
	if m[1] != "" {
		return m[1], true
	}
	return m[2], true
}

// AnchorMachines are, for a hub route rest, the machines whose rows hold the project among the machines of the spaces,
// the most recently changed first; nil when none. A hub route needs a machine only to read the rows from (store.go:
// key), so one that holds the project answers, online or not; the proxy takes the first the person may open (admit),
// since a teammate's own machine is closed to others by the owner's rule (own-work) even when the project is shared.
func (s *Service) AnchorMachines(ctx context.Context, spaceIDs []string, rest string) []string {
	project, ok := HubRoute(rest)
	if !ok || project == "" || len(spaceIDs) == 0 {
		return nil
	}
	marks := strings.TrimSuffix(strings.Repeat("?,", len(spaceIDs)), ",")
	args := []any{project}
	for _, id := range spaceIDs {
		args = append(args, id)
	}
	query := `SELECT p.machine_id FROM design_projects p JOIN machines m ON m.id = p.machine_id
  WHERE p.project_id = ? AND m.space_id IN (` + marks + `) AND m.revoked_at IS NULL
  ORDER BY p.updated_at DESC, p.machine_id LIMIT 8`
	if s.shared {
		// The project owner may have a private machine. Offer other machines in the same
		// space after the machine that holds the row; the proxy applies admission to each.
		query = `SELECT candidate.id FROM design_projects p JOIN machines holder ON holder.id=p.machine_id
            JOIN machines candidate ON candidate.space_id=holder.space_id
            WHERE p.project_id=? AND holder.space_id IN (` + marks + `) AND candidate.revoked_at IS NULL
            GROUP BY candidate.id ORDER BY MAX(p.updated_at) DESC, MAX(CASE WHEN candidate.id=p.machine_id THEN 1 ELSE 0 END) DESC, candidate.id`
	}
	if match := workspaceInvite.FindStringSubmatch(rest); match != nil {
		args[0] = store.HashToken(match[1])
		query = `SELECT candidate.id FROM design_invites i JOIN machines owner ON owner.id=i.machine_id JOIN machines candidate ON candidate.space_id=owner.space_id
      WHERE i.token_hash=? AND owner.space_id IN (` + marks + `) AND candidate.revoked_at IS NULL ORDER BY candidate.id`
		if !s.shared {
			query = strings.Replace(query, "AND candidate.revoked_at", "AND owner.revoked_at IS NULL AND candidate.revoked_at", 1)
		}
	}
	rows, err := s.db.S().Q().Query(ctx, query, args...)
	if err != nil {
		return nil
	}
	defer rows.Close()
	var ids []string
	for rows.Next() {
		var id string
		if rows.Scan(&id) != nil {
			return nil
		}
		ids = append(ids, id)
	}
	if rows.Err() != nil {
		return nil
	}
	return ids
}

// scopedHolder resolves only the named project's access record, within the space of the
// admitted machine. With local storage the same slug may legitimately exist twice: a card key (cardkey.go) names the
// copy to read, and without one a slug held twice is not found.
func (s *Service) scopedHolder(ctx context.Context, anchor store.Machine, user store.User, project, invite, card string) (store.Machine, error) {
	// Another space's project (foreign.go): by its card, or by an invitation to it the person accepts.
	if held, ok, err := s.foreignHolder(ctx, anchor, user, project, card); err != nil || ok {
		return held, err
	}
	if held, ok, err := s.foreignInvite(ctx, anchor, user, invite); err != nil || ok {
		return held, err
	}
	if s.shared || anchor.SpaceID == "" {
		return anchor, nil
	}
	db := s.db.S()
	var id string
	var err error
	if invite != "" {
		if !store.ValidDesignInviteToken(invite) {
			return store.Machine{}, fail("not_found", "Ссылка не найдена")
		}
		err = db.Q().QueryRow(ctx, `SELECT i.machine_id FROM design_invites i JOIN machines m ON m.id=i.machine_id
    WHERE i.token_hash=? AND m.space_id=? AND m.revoked_at IS NULL AND m.disabled_at IS NULL`, store.HashToken(invite), anchor.SpaceID).Scan(&id)
	} else if card != "" {
		id, err = s.holderByCard(ctx, anchor, project, card)
	} else {
		var count int
		err = db.Q().QueryRow(ctx, `SELECT COUNT(*), COALESCE(MAX(m.id),'') FROM design_projects p JOIN machines m ON m.id=p.machine_id
    WHERE m.space_id=? AND p.project_id=? AND m.revoked_at IS NULL AND m.disabled_at IS NULL`, anchor.SpaceID, project).Scan(&count, &id)
		if err == nil && count == 0 {
			return anchor, nil
		}
		if err == nil && count > 1 {
			return store.Machine{}, fail("not_found", "Проект не найден")
		}
	}
	if errors.Is(err, sql.ErrNoRows) {
		return store.Machine{}, fail("not_found", "Проект не найден")
	}
	if err != nil {
		return store.Machine{}, err
	}
	if id != anchor.ID || invite != "" {
		verified, err := db.UserIDByVerifiedEmail(ctx, user.Email)
		if err != nil || user.DisabledAt != nil || verified != user.ID {
			return store.Machine{}, fail("forbidden", "Нужен подтверждённый аккаунт")
		}
	}
	return db.MachineByID(ctx, id)
}

// HasHubDesignAccess says whether u may open hub-served Sinopia pages without any admitted machine: the hub has a
// design store and u either belongs to a space or holds a personal grant in another space.
func (s *Service) HasHubDesignAccess(ctx context.Context, u store.User) bool {
	if s.view == nil || u.DisabledAt != nil {
		return false
	}
	if sps, err := s.db.S().SpacesByUser(ctx, u.ID); err == nil && len(sps) > 0 {
		return true
	}
	if cands, err := s.foreignCandidates(ctx, u); err == nil && len(cands) > 0 {
		return true
	}
	return false
}

// ServeHubOnly answers hub-owned Sinopia routes (store, access, store-library, deck/video/site reads & comments) for a
// signed-in person who has no admitted machine. It resolves an anchor strictly as a space/DB key and never expects the
// caller to forward to a runtime machine.
func (s *Service) ServeHubOnly(w http.ResponseWriter, r *http.Request, u store.User) bool {
	if s.view == nil || u.DisabledAt != nil {
		return false
	}
	project, isHub := HubRoute(r.URL.Path)
	isEdit := false
	if !isHub {
		if m := editPath.FindStringSubmatch(r.URL.EscapedPath()); m != nil && EditRoutes[m[1]] {
			if _, ok := editNeed(m[1], r.Method); ok {
				isEdit = true
				project = r.URL.Query().Get("artifact")
				if project == "" && r.Method != http.MethodGet && r.Method != http.MethodHead {
					raw, err := io.ReadAll(io.LimitReader(r.Body, editBodyMax+1))
					r.Body = io.NopCloser(io.MultiReader(bytes.NewReader(raw), r.Body))
					if err == nil && len(raw) <= editBodyMax {
						var b struct {
							Artifact string `json:"artifact"`
						}
						_ = json.Unmarshal(raw, &b)
						project = b.Artifact
					}
				}
			}
		}
	}
	if !isHub && !isEdit {
		return false
	}
	anchor, ok := s.hubOnlyAnchor(r.Context(), u, r.URL.Path, project, r.URL.Query().Get("card"))
	if !ok {
		return false
	}
	asked := r.Clone(r.Context())
	if isEdit {
		q := asked.URL.Query()
		if q.Get("from") == "" {
			q.Set("from", "store")
			u2 := *asked.URL
			u2.RawQuery = q.Encode()
			asked.URL = &u2
		}
	}
	return s.ServeMachine(w, asked, u, anchor)
}

func (s *Service) hubOnlyAnchor(ctx context.Context, u store.User, rest, project, card string) (store.Machine, bool) {
	st := s.db.S()
	sps, err := st.SpacesByUser(ctx, u.ID)
	var spaceIDs []string
	if err == nil && len(sps) > 0 {
		spaceIDs = make([]string, 0, len(sps))
		for _, sp := range sps {
			spaceIDs = append(spaceIDs, sp.ID)
		}
		if project != "" {
			if ids := s.AnchorMachines(ctx, spaceIDs, rest); len(ids) > 0 {
				if m, err := st.MachineByID(ctx, ids[0]); err == nil {
					return m, true
				}
			}
			marks := strings.TrimSuffix(strings.Repeat("?,", len(spaceIDs)), ",")
			args := make([]any, 0, len(spaceIDs)+1)
			args = append(args, project)
			for _, id := range spaceIDs {
				args = append(args, id)
			}
			var holderID string
			if err := st.Q().QueryRow(ctx, `SELECT p.machine_id FROM design_projects p JOIN machines m ON m.id=p.machine_id
				WHERE p.project_id=? AND m.space_id IN (`+marks+`) ORDER BY `+liveFirst+`, p.updated_at DESC, p.machine_id LIMIT 1`, args...).Scan(&holderID); err == nil && holderID != "" {
				if m, err := st.MachineByID(ctx, holderID); err == nil {
					return m, true
				}
			}
		}
	}
	// If a specific project wasn't found in the user's own spaces (or user has no spaces), check personal grants in other spaces.
	cands, cerr := s.foreignCandidates(ctx, u)
	if cerr == nil && len(cands) > 0 {
		if project != "" {
			for _, c := range cands {
				if c[0] != project {
					continue
				}
				if card != "" && cardKey(c[1], c[0]) != card {
					continue
				}
				if m, err := st.MachineByID(ctx, c[1]); err == nil {
					return m, true
				}
			}
		} else if len(spaceIDs) == 0 {
			if m, err := st.MachineByID(ctx, cands[0][1]); err == nil {
				return m, true
			}
		}
	}
	if len(spaceIDs) == 0 {
		return store.Machine{}, false
	}
	for _, sid := range spaceIDs {
		if ms, err := st.MachinesBySpace(ctx, sid); err == nil {
			for _, m := range ms {
				if m.RevokedAt == nil && m.DisabledAt == nil {
					return m, true
				}
			}
		}
	}
	// Space exists without any machines yet: a synthetic hub anchor still serves store routes for that space.
	return store.Machine{ID: "__hub__", SpaceID: spaceIDs[0]}, true
}
