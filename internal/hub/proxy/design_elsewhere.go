package proxy

import (
	"context"
	"net/http"
	"strings"
)

// designElsewhere: a link to a design names the machine it was saved on (a comment's notice, an access answer), and
// the person who follows it may have no access to that machine even when the design is open to them (the owner of the
// space reading a teammate's comment). A design lives in the hub's store of the space, so any place of the person's
// opens it: the fleet's workspace when the space has it, else a machine of theirs in the same space, else one in a
// space of theirs. The design page then decides by the design's own access (and shows the request button).
// It answers true when it sent the person on.
func (s *Service) designElsewhere(w http.ResponseWriter, r *http.Request, id string) bool {
	if !isNavigation(r) || r.URL.Query().Get("runtime") == "1" {
		return false
	}
	rest, ok := strings.CutPrefix(r.URL.Path, "/m/"+id+"/designly/")
	if !ok || rest == "" || strings.HasPrefix(rest, "invite/") {
		return false
	}
	p, err := s.auth.Authenticate(r)
	if err != nil || p == nil {
		return false
	}
	ctx := r.Context()
	if _, _, err := s.admitView(ctx, p.User.ID, id); err == nil {
		return false
	}
	target := s.designPlace(ctx, p.User.ID, id)
	if target == "" {
		return false
	}
	u := target + "/designly/" + rest
	if r.URL.RawQuery != "" {
		u += "?" + r.URL.RawQuery
	}
	http.Redirect(w, r, u, http.StatusFound)
	return true
}

// designPlace is the base path of a place the person may open a design of the machine's space in ("" when none).
func (s *Service) designPlace(ctx context.Context, userID, machine string) string {
	m, err := s.db.S().MachineByID(ctx, machine)
	if err != nil || m.SpaceID == "" {
		return ""
	}
	if _, err := s.spaces.Access(ctx, userID, m.SpaceID); err == nil {
		if sp, err := s.db.S().SpaceByID(ctx, m.SpaceID); err == nil && s.Workspace() && s.fleetOn(ctx, sp) {
			return workspaceBase
		}
		if mine, err := s.db.S().MachinesByUser(ctx, m.SpaceID, userID); err == nil {
			for _, x := range mine {
				if x.ID == machine || x.DisabledAt != nil {
					continue
				}
				if _, _, err := s.admitView(ctx, userID, x.ID); err == nil {
					return "/m/" + x.ID
				}
			}
		}
		if ms, err := s.db.S().MachinesBySpace(ctx, m.SpaceID); err == nil {
			for _, x := range ms {
				if x.ID == machine || x.RevokedAt != nil || x.DisabledAt != nil {
					continue
				}
				if _, _, err := s.admitView(ctx, userID, x.ID); err == nil {
					return "/m/" + x.ID
				}
			}
		}
		return ""
	}
	return ""
}
