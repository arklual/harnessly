package designaccess

import (
	"context"
	"regexp"
	"strings"
)

// hubRoute is the path (after /agents) of what the hub answers itself: Sinopia's access, store and people routes. They
// name a space and a project, not a machine (HRN-1464).
var hubRoute = regexp.MustCompile(`^/api/[A-Za-z0-9_-]+(?:/design/(?:access|store)/([a-z0-9][a-z0-9-]{0,62})(?:/.*)?|/design/store-library(?:/changes)?|/design/store-(?:cover|records-check|work-machine)|/docs/people|/access/(?:design(?:/.*)?|kit(?:/.*)?|me|directory))$`)

// HubRoute says whether rest is a route the hub answers itself, and the project it names ("" when it names none).
func HubRoute(rest string) (project string, ok bool) {
	m := hubRoute.FindStringSubmatch(rest)
	if m == nil {
		return "", false
	}
	return m[1], true
}

// AnchorMachine is, for a hub route rest, the machine whose rows hold the project among the machines of the spaces: the most recently changed
// one, "" when none. A hub route needs a machine only to read the rows from (store.go: key), so the one that holds the
// project answers, online or not.
func (s *Service) AnchorMachine(ctx context.Context, spaceIDs []string, rest string) string {
	project, ok := HubRoute(rest)
	if !ok || project == "" || len(spaceIDs) == 0 {
		return ""
	}
	marks := strings.TrimSuffix(strings.Repeat("?,", len(spaceIDs)), ",")
	args := []any{project}
	for _, id := range spaceIDs {
		args = append(args, id)
	}
	var id string
	err := s.db.S().Q().QueryRow(ctx, `SELECT p.machine_id FROM design_projects p JOIN machines m ON m.id = p.machine_id
		WHERE p.project_id = ? AND m.space_id IN (`+marks+`) AND m.revoked_at IS NULL
		ORDER BY p.updated_at DESC, p.machine_id LIMIT 1`, args...).Scan(&id)
	if err != nil {
		return ""
	}
	return id
}
