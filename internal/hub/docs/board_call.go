package docs

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/url"
	"regexp"
	"strings"

	"github.com/ly-solutions/harnessly/internal/hub/store"
	"github.com/ly-solutions/harnessly/internal/hubproto"
)

// A person who calls @harnessly in a comment on a board no conversation drew (a board made in the boards app) gets the
// agent on their own machine, with the board closed (HRN-1469, docs/hub/docs.md «@harnessly on a board»): the hub binds
// the board to the caller's machine seen last, and the comment goes the way a comment on a bound board goes — to that
// machine's chat of the board, a new one the first time, typed into it or queued while it works, tried again every
// minute while the machine is away (a day at most). The caller's bell says the machine is awaited, and rings again when
// the agent answers in the thread.

// newBoardTab names no tab: the machine starts a conversation for the board's first comment and the hub keeps its id.
// As the binding's session it marks a board bound by a call: the hub takes its events without the rollout switch.
const newBoardTab = "board-call"

var agentCallRe = regexp.MustCompile(`(?i)(^|\s)@harnessly\b`)

// calledAgent says whether a person's comment calls the agent: the boards service marks it in mentions, an older one
// leaves it in the words.
func calledAgent(ev boardEvent) bool {
	m := ev.Message
	if m == nil || m.AuthorKind == "agent" || (ev.Event != "thread.created" && ev.Event != "thread.replied") {
		return false
	}
	var items []boardMention
	if len(m.Mentions) > 0 && json.Unmarshal(m.Mentions, &items) == nil {
		for _, it := range items {
			if it.Agent {
				return true
			}
		}
	}
	return agentCallRe.MatchString(m.Text)
}

// caller is the hub user who wrote the comment: by the boards service's stable id, else by the e-mail it gave.
func (s *Service) caller(ctx context.Context, ev boardEvent) (store.User, bool) {
	m := ev.Message
	var emails map[string]string
	if uid, _ := s.mentionedUser(ctx, m.AuthorID, &emails); uid != "" {
		u, err := s.db.S().UserByID(ctx, uid)
		return u, err == nil
	}
	if m.AuthorEmail == nil || strings.TrimSpace(*m.AuthorEmail) == "" {
		return store.User{}, false
	}
	u, err := s.db.S().UserByEmail(ctx, strings.ToLower(strings.TrimSpace(*m.AuthorEmail)))
	if err != nil || u.DisabledAt != nil {
		return store.User{}, false
	}
	return u, true
}

// callersMachine is the machine of the person that was on the line last: neither revoked nor switched off.
func (s *Service) callersMachine(ctx context.Context, userID string) (store.Machine, bool) {
	var id string
	err := s.db.S().Q().QueryRow(ctx, `SELECT id FROM machines WHERE created_by = ? AND revoked_at IS NULL AND disabled_at IS NULL
		ORDER BY CASE WHEN last_seen_at IS NULL THEN 1 ELSE 0 END, last_seen_at DESC, created_at DESC LIMIT 1`, userID).Scan(&id)
	if err != nil {
		return store.Machine{}, false
	}
	m, err := s.db.S().MachineByID(ctx, id)
	return m, err == nil
}

// bindCalledBoard binds a board nobody drew to the machine of the person who calls the agent on it; nil when the
// caller or a machine of theirs is not known here (the event then goes as before).
func (s *Service) bindCalledBoard(ctx context.Context, ev boardEvent) (*boardBinding, error) {
	u, ok := s.caller(ctx, ev)
	if !ok {
		return nil, nil
	}
	mc, ok := s.callersMachine(ctx, u.ID)
	if !ok {
		return nil, nil
	}
	tab := newBoardTab
	if err := s.bindBoard(ctx, mc, hubproto.DocBinding{Slug: ev.Slug, Kind: "board", Title: firstNonEmpty(strings.TrimSpace(ev.Title), ev.Slug),
		TabID: &tab, SessionName: &tab, Provider: "claude"}); err != nil {
		return nil, err
	}
	return s.boardBinding(ctx, ev.Slug)
}

// keepBoardTab keeps the conversation the machine gave a board's comment: the next comment goes to the same chat.
func (s *Service) keepBoardTab(ctx context.Context, slug string, answer json.RawMessage) {
	var out struct {
		TabID string `json:"tabId"`
	}
	if json.Unmarshal(answer, &out) != nil || out.TabID == "" {
		return
	}
	if _, err := s.db.S().Q().Exec(ctx, `UPDATE board_bindings SET tab_id = ?, updated_at = ? WHERE slug = ? AND (tab_id IS NULL OR tab_id <> ?)`,
		out.TabID, s.now().UnixMilli(), slug, out.TabID); err != nil {
		s.log.Warn("board conversation not kept", "slug", slug, "error", err)
	}
}

// boardOwner is the hub user a board is bound to.
func (s *Service) boardOwner(ctx context.Context, email string) (store.User, bool) {
	if email == "" {
		return store.User{}, false
	}
	u, err := s.db.S().UserByEmail(ctx, email)
	if err != nil || u.DisabledAt != nil {
		return store.User{}, false
	}
	return u, true
}

func threadLink(slug, thread string) string {
	return "/apps/" + boardsAppID + "?" + url.Values{"o": {slug}, "th": {thread}}.Encode()
}

// ringAgentAnswer tells the person a board is bound to that the agent answered in a thread of it.
func (s *Service) ringAgentAnswer(ctx context.Context, b *boardBinding, ev boardEvent) {
	m := ev.Message
	if s.bell == nil || b == nil || m == nil || m.AuthorKind != "agent" || m.ID == "" ||
		(ev.Event != "thread.created" && ev.Event != "thread.replied") {
		return
	}
	u, ok := s.boardOwner(ctx, b.Owner)
	if !ok {
		return
	}
	title := "Агент ответил на доске «" + firstNonEmpty(clip(strings.TrimSpace(ev.Title), 80), b.Title, ev.Slug) + "»"
	s.bell(ctx, u.ID, strings.ToLower(u.Email), "agent:"+ev.Slug+":"+m.ID, title, mentionLine(m.Text), threadLink(ev.Slug, ev.Thread.ID))
}

// ringAwaited tells the person once that a comment for the agent waits for their machine.
func (s *Service) ringAwaited(ctx context.Context, p *pending) {
	if s.bell == nil || !p.board {
		return
	}
	var owner, name string
	err := s.db.S().Q().QueryRow(ctx, `SELECT b.owner_email, COALESCE(m.name, '') FROM board_bindings b LEFT JOIN machines m ON m.id = b.machine_id
		WHERE b.slug = ?`, p.slug).Scan(&owner, &name)
	if errors.Is(err, sql.ErrNoRows) || err != nil {
		return
	}
	u, ok := s.boardOwner(ctx, owner)
	if !ok {
		return
	}
	text := "Агент возьмёт комментарий, когда машина будет на связи"
	if name != "" {
		text = "Агент возьмёт комментарий, когда машина «" + name + "» будет на связи"
	}
	thread := firstNonEmpty(p.external, p.threadID)
	s.bell(ctx, u.ID, strings.ToLower(u.Email), "wait:"+p.id, "Ждёт машину · «"+firstNonEmpty(p.title, p.slug)+"»", text, threadLink(p.slug, thread))
}
