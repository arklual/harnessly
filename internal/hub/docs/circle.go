package docs

import (
	"context"
	"strings"

	"github.com/ly-solutions/harnessly/internal/hub/auth"
	"github.com/ly-solutions/harnessly/internal/hub/store"
)

// A document has no space of its own, so whose team it belongs to is read from what the hub does know: the space of
// the machine that published it, and when there is none, the spaces of its owner. The team level of a document
// reaches only the people of those organizations; a share by name and a guest link reach whoever they name.

// circle answers, for one signed-in person and one request, whether a document is of their organizations. It keeps
// what it read.
type circle struct {
	s     *Service
	p     *auth.Principal
	mine  map[string]bool
	homes map[string]map[string]bool
}

func (s *Service) circleOf(p *auth.Principal) *circle {
	return &circle{s: s, p: p, homes: map[string]map[string]bool{}}
}

// orgKey is the organization a space is a tenant of, or the space itself when it has none.
func orgKey(sp store.Space) string {
	if sp.OrgID != "" {
		return sp.OrgID
	}
	return "space:" + sp.ID
}

func (c *circle) ofUser(ctx context.Context, userID string) map[string]bool {
	out := map[string]bool{}
	if userID == "" {
		return out
	}
	spaces, err := c.s.db.S().SpacesByUser(ctx, userID)
	if err != nil {
		c.s.log.Warn("spaces of a person not read", "error", err)
		return out
	}
	for _, sp := range spaces {
		out[orgKey(sp.Space)] = true
	}
	return out
}

// home is the organizations a document belongs to.
func (c *circle) home(ctx context.Context, m *meta) map[string]bool {
	if m.MachineID != "" {
		if h, ok := c.homes["m:"+m.MachineID]; ok {
			return h
		}
		if mc, err := c.s.db.S().MachineByID(ctx, m.MachineID); err == nil && mc.SpaceID != "" {
			if sp, err := c.s.db.S().SpaceByID(ctx, mc.SpaceID); err == nil {
				h := map[string]bool{orgKey(sp): true}
				c.homes["m:"+m.MachineID] = h
				return h
			}
		}
	}
	owner := strings.ToLower(strings.TrimSpace(m.OwnerEmail))
	if owner == "" {
		return nil
	}
	if h, ok := c.homes["o:"+owner]; ok {
		return h
	}
	h := map[string]bool{}
	if u, err := c.s.db.S().UserByEmail(ctx, owner); err == nil {
		h = c.ofUser(ctx, u.ID)
	}
	c.homes["o:"+owner] = h
	return h
}

// holds reports whether the document is of an organization the person is a member of.
func (c *circle) holds(ctx context.Context, m *meta) bool {
	if m == nil {
		return false
	}
	if c.mine == nil {
		c.mine = c.ofUser(ctx, c.p.User.ID)
	}
	for k := range c.home(ctx, m) {
		if c.mine[k] {
			return true
		}
	}
	return false
}
