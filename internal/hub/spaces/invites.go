package spaces

import (
	"context"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/ly-solutions/harnessly/internal/hub/auth"
	"github.com/ly-solutions/harnessly/internal/hub/events"
	"github.com/ly-solutions/harnessly/internal/hub/httpx"
	"github.com/ly-solutions/harnessly/internal/hub/ratelimit"
	"github.com/ly-solutions/harnessly/internal/hub/store"
)

const (
	inviteDays      = 7
	maxEmailInvites = 20
	// activeInviteCap bounds the invitations a space can have open at once.
	activeInviteCap  = 200
	defaultLinkUses  = 20
	maxLinkUses      = 1000
	maxRememberedURL = 1000
)

// InviteView is an invitation as the API sends it.
type InviteView struct {
	ID        string  `json:"id"`
	Kind      string  `json:"kind"`
	Email     *string `json:"email"`
	Role      string  `json:"role"`
	URL       string  `json:"url,omitempty"`
	Sent      *bool   `json:"sent,omitempty"`
	MaxUses   *int    `json:"maxUses"`
	Uses      int     `json:"uses"`
	ExpiresAt string  `json:"expiresAt"`
	CreatedAt string  `json:"createdAt"`
}

func inviteView(iv store.Invite) InviteView {
	v := InviteView{ID: iv.ID, Kind: iv.Kind, Role: iv.Role, MaxUses: iv.MaxUses, Uses: iv.Uses,
		ExpiresAt: httpx.Time(iv.ExpiresAt), CreatedAt: httpx.Time(iv.CreatedAt)}
	if iv.Kind == "email" {
		e := iv.Email
		v.Email = &e
	}
	return v
}

// newToken is a 128-bit invitation token.
func newToken() string { return store.RandomBase32(16) }

func (s *Service) inviteURL(token string) string { return s.cfg.PublicURL + "/invite/" + token }

func (s *Service) inviteByEmail(w http.ResponseWriter, r *http.Request, p *auth.Principal) error {
	var req struct {
		Emails []string
		Role   string
		// TeamID is a team of the space the people join with their invitation (HRN-762).
		TeamID string
	}
	if err := httpx.Decode(r, &req); err != nil {
		return err
	}
	// The owner may invite a co-owner (a tenant admin) as well as a member; empty keeps the old default.
	role := store.RoleMember
	switch req.Role {
	case "", store.RoleMember:
	case store.RoleOwner:
		role = store.RoleOwner
	default:
		return httpx.Invalid("role", "Роль приглашённого — участник или админ")
	}
	if len(req.Emails) == 0 {
		return httpx.Invalid("emails", "Укажите хотя бы один адрес")
	}
	if len(req.Emails) > maxEmailInvites {
		return httpx.Invalid("emails", "За раз можно пригласить не больше 20 человек")
	}
	seen := map[string]bool{}
	var emails []string
	for _, raw := range req.Emails {
		e, ok := auth.NormalizeEmail(raw)
		if !ok {
			return httpx.Invalid("emails", "Некорректный адрес: "+truncateForMessage(raw))
		}
		if !seen[e] {
			seen[e] = true
			emails = append(emails, e)
		}
	}
	ctx := r.Context()
	spaceID := r.PathValue("spaceId")
	if err := s.Owner(ctx, p.User.ID, spaceID); err != nil {
		return err
	}
	if err := s.checkTeam(ctx, spaceID, req.TeamID); err != nil {
		return err
	}
	// Mail leaves the hub on the owner's word: bound how much of it one owner can make.
	for range emails {
		if ok, retry := s.lim.Allow("invite:"+p.User.ID, 60, time.Hour); !ok {
			return httpx.RateLimited(ratelimit.RetrySeconds(retry))
		}
	}
	st := s.db.S()
	sp, err := st.SpaceByID(ctx, spaceID)
	if err != nil {
		return err
	}
	now := s.now().UTC()
	active, err := st.ActiveInvites(ctx, spaceID, now)
	if err != nil {
		return err
	}
	if len(active)+len(emails) > activeInviteCap {
		return httpx.Conflict("invite_limit", "Слишком много открытых приглашений, отзовите ненужные")
	}
	members, err := st.Members(ctx, spaceID)
	if err != nil {
		return err
	}
	memberID := map[string]string{}
	for _, m := range members {
		memberID[m.Email] = m.UserID
	}
	inviter, err := st.InviterLabel(ctx, p.User.ID)
	if err != nil {
		return err
	}

	out, joined := []InviteView{}, []string{}
	for _, email := range emails {
		if uid, ok := memberID[email]; ok {
			// Already in the tenant: no letter, but the team the owner named takes them at once (HRN-970: before, the
			// address was dropped silently and the person never reached the team or its machines).
			if req.TeamID != "" {
				if err := st.AddTeamMember(ctx, req.TeamID, uid, false, now); err != nil {
					return err
				}
			}
			joined = append(joined, email)
			continue
		}
		token := newToken()
		one := 1
		iv := store.Invite{
			SpaceID: spaceID, Kind: "email", Email: email, TokenHash: store.HashToken(token), Role: role,
			MaxUses: &one, ExpiresAt: now.Add(inviteDays * 24 * time.Hour), CreatedBy: p.User.ID, CreatedAt: now,
		}
		err := s.db.Tx(ctx, func(tx store.Store) error {
			// A second invitation to the same address replaces the first: only the newest link works.
			for _, old := range active {
				if old.Kind == "email" && old.Email == email {
					if _, err := tx.RevokeInvite(ctx, spaceID, old.ID, now); err != nil {
						return err
					}
				}
			}
			if err := tx.CreateInvite(ctx, &iv); err != nil {
				return err
			}
			return s.setInviteTeam(ctx, tx, iv.ID, req.TeamID)
		})
		if err != nil {
			return err
		}
		link := s.inviteURL(token)
		sent, mailErr := s.mailer.SendInvite(ctx, email, inviter, sp.Name, link, iv.ExpiresAt)
		if mailErr != nil {
			// The invitation exists and the owner gets its link below, so a mail that did not leave is not a failure.
			s.log.Warn("invitation mail failed", "space", spaceID, "error", mailErr)
			sent = false
		}
		v := inviteView(iv)
		v.URL, v.Sent = link, &sent
		out = append(out, v)
	}
	s.auth.Audit(ctx, p.User.ID, "invite_created", r, spaceID+" email x"+strconv.Itoa(len(out)))
	s.events.PublishJSON(spaceID, "members", struct{}{}, false)
	s.peopleChanged(ctx, spaceID, events.KindInvites, "", false)
	if len(joined) > 0 {
		// People who were in the space already went straight into the team.
		s.peopleChanged(ctx, spaceID, events.KindMembers, "", false)
	}
	httpx.WriteJSON(w, http.StatusCreated, map[string]any{"invites": out, "joined": joined})
	return nil
}

func (s *Service) inviteByLink(w http.ResponseWriter, r *http.Request, p *auth.Principal) error {
	var req struct {
		MaxUses *int
		Days    *int
		TeamID  string
	}
	if err := httpx.Decode(r, &req); err != nil {
		return err
	}
	maxUses, days := defaultLinkUses, inviteDays
	if req.MaxUses != nil {
		if *req.MaxUses < 1 || *req.MaxUses > maxLinkUses {
			return httpx.Invalid("maxUses", "Число переходов — от 1 до 1000")
		}
		maxUses = *req.MaxUses
	}
	if req.Days != nil {
		if *req.Days < 1 || *req.Days > inviteDays {
			return httpx.Invalid("days", "Срок — от 1 до 7 дней")
		}
		days = *req.Days
	}
	ctx := r.Context()
	spaceID := r.PathValue("spaceId")
	if err := s.Owner(ctx, p.User.ID, spaceID); err != nil {
		return err
	}
	if err := s.checkTeam(ctx, spaceID, req.TeamID); err != nil {
		return err
	}
	st := s.db.S()
	now := s.now().UTC()
	active, err := st.ActiveInvites(ctx, spaceID, now)
	if err != nil {
		return err
	}
	// The remembered link is the space's plain one: a link into a team is always a new one.
	if req.MaxUses == nil && req.Days == nil && req.TeamID == "" {
		for _, iv := range active {
			if iv.Kind != "link" {
				continue
			}
			if t, err := st.InviteTeam(ctx, iv.ID); err != nil {
				return err
			} else if t != "" {
				continue
			}
			v := inviteView(iv)
			v.URL = s.rememberedURL(iv.ID)
			httpx.WriteJSON(w, http.StatusOK, map[string]any{"invite": v})
			return nil
		}
	}
	if len(active) >= activeInviteCap {
		return httpx.Conflict("invite_limit", "Слишком много открытых приглашений, отзовите ненужные")
	}
	token := newToken()
	iv := store.Invite{
		SpaceID: spaceID, Kind: "link", TokenHash: store.HashToken(token), Role: store.RoleMember, MaxUses: &maxUses,
		ExpiresAt: now.Add(time.Duration(days) * 24 * time.Hour), CreatedBy: p.User.ID, CreatedAt: now,
	}
	if err := s.db.Tx(ctx, func(tx store.Store) error {
		if err := tx.CreateInvite(ctx, &iv); err != nil {
			return err
		}
		return s.setInviteTeam(ctx, tx, iv.ID, req.TeamID)
	}); err != nil {
		return err
	}
	link := s.inviteURL(token)
	s.rememberURL(iv.ID, link)
	s.auth.Audit(ctx, p.User.ID, "invite_created", r, spaceID+" link")
	s.events.PublishJSON(spaceID, "members", struct{}{}, false)
	s.peopleChanged(ctx, spaceID, events.KindInvites, "", false)
	v := inviteView(iv)
	v.URL = link
	httpx.WriteJSON(w, http.StatusCreated, map[string]any{"invite": v})
	return nil
}

// checkTeam says that teamID, when given, is a team of the space.
func (s *Service) checkTeam(ctx context.Context, spaceID, teamID string) error {
	if teamID == "" {
		return nil
	}
	t, err := s.db.S().TeamByID(ctx, teamID)
	if errors.Is(err, store.ErrNotFound) || (err == nil && t.SpaceID != spaceID) {
		return httpx.Invalid("teamId", "Такой команды нет в этом пространстве")
	}
	return err
}

func (s *Service) setInviteTeam(ctx context.Context, tx store.Store, inviteID, teamID string) error {
	if teamID == "" {
		return nil
	}
	return tx.SetInviteTeam(ctx, inviteID, teamID)
}

func (s *Service) rememberURL(id, url string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if len(s.linkURLs) >= maxRememberedURL {
		s.linkURLs = map[string]string{}
	}
	s.linkURLs[id] = url
}

func (s *Service) rememberedURL(id string) string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.linkURLs[id]
}

func (s *Service) forgetURL(id string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	delete(s.linkURLs, id)
}

func (s *Service) listInvites(w http.ResponseWriter, r *http.Request, p *auth.Principal) error {
	ctx := r.Context()
	spaceID := r.PathValue("spaceId")
	if err := s.Owner(ctx, p.User.ID, spaceID); err != nil {
		return err
	}
	ivs, err := s.db.S().ActiveInvites(ctx, spaceID, s.now())
	if err != nil {
		return err
	}
	out := make([]InviteView, 0, len(ivs))
	for _, iv := range ivs {
		out = append(out, inviteView(iv))
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"invites": out})
	return nil
}

func (s *Service) revokeInvite(w http.ResponseWriter, r *http.Request, p *auth.Principal) error {
	ctx := r.Context()
	spaceID, id := r.PathValue("spaceId"), r.PathValue("inviteId")
	if err := s.Owner(ctx, p.User.ID, spaceID); err != nil {
		return err
	}
	ok, err := s.db.S().RevokeInvite(ctx, spaceID, id, s.now().UTC())
	if err != nil {
		return err
	}
	if !ok {
		return httpx.ErrNotFound
	}
	s.forgetURL(id)
	s.auth.Audit(ctx, p.User.ID, "invite_revoked", r, spaceID+" "+id)
	s.events.PublishJSON(spaceID, "members", struct{}{}, false)
	s.peopleChanged(ctx, spaceID, events.KindInvites, "", false)
	httpx.NoContent(w)
	return nil
}

// maskEmail turns r.ivanov@company.ru into r***@company.ru.
func maskEmail(email string) string {
	at := strings.LastIndexByte(email, '@')
	if at < 1 {
		return "***"
	}
	first := []rune(email[:at])[0]
	return string(first) + "***" + email[at:]
}

// valid says whether an invitation can still be used.
func valid(iv store.Invite, now time.Time) bool {
	return iv.RevokedAt == nil && iv.ExpiresAt.After(now) && (iv.MaxUses == nil || iv.Uses < *iv.MaxUses)
}

func (s *Service) invitationByToken(r *http.Request) (store.Invite, error) {
	token := r.PathValue("token")
	if len(token) < 20 || len(token) > 64 {
		return store.Invite{}, httpx.ErrNotFound
	}
	iv, err := s.db.S().InviteByTokenHash(r.Context(), store.HashToken(token))
	if errors.Is(err, store.ErrNotFound) {
		return store.Invite{}, httpx.ErrNotFound
	}
	return iv, err
}

func (s *Service) peekInvite(w http.ResponseWriter, r *http.Request) error {
	ip := ratelimit.IPKey(s.auth.ClientIP(r))
	if ok, retry := s.lim.Allow("invite-peek:"+ip, 60, 10*time.Minute); !ok {
		return httpx.RateLimited(ratelimit.RetrySeconds(retry))
	}
	iv, err := s.invitationByToken(r)
	if err != nil {
		return err
	}
	ctx := r.Context()
	st := s.db.S()
	sp, err := st.SpaceByID(ctx, iv.SpaceID)
	if err != nil {
		return err
	}
	// The link goes to people the owner chose, but a link gets forwarded: the inviter is shown by name, else by a
	// masked address.
	by, err := st.UserByID(ctx, iv.CreatedBy)
	if err != nil {
		return err
	}
	inviter := by.Name
	if inviter == "" {
		inviter = maskEmail(by.Email)
	}
	var email *string
	if iv.Kind == "email" {
		m := maskEmail(iv.Email)
		email = &m
	}
	out := map[string]any{
		"spaceName": sp.Name, "inviterName": inviter, "kind": iv.Kind, "email": email, "valid": valid(iv, s.now()),
	}
	if teamID, err := st.InviteTeam(ctx, iv.ID); err != nil {
		return err
	} else if t, err := st.TeamByID(ctx, teamID); teamID != "" && err == nil && t.SpaceID == sp.ID {
		out["teamName"] = t.Name
	}
	httpx.WriteJSON(w, http.StatusOK, out)
	return nil
}

func (s *Service) acceptInvite(w http.ResponseWriter, r *http.Request, p *auth.Principal) error {
	ctx := r.Context()
	if ok, retry := s.lim.Allow("invite-accept:"+p.User.ID, 30, 10*time.Minute); !ok {
		return httpx.RateLimited(ratelimit.RetrySeconds(retry))
	}
	iv, err := s.invitationByToken(r)
	if err != nil {
		return err
	}
	st := s.db.S()
	now := s.now().UTC()
	sp, err := st.SpaceByID(ctx, iv.SpaceID)
	if err != nil {
		return err
	}
	ref := func(role string) map[string]any {
		return map[string]any{"space": auth.SpaceRef{ID: sp.ID, Slug: sp.Slug, Name: sp.Name, Role: role}}
	}

	// Someone who is in the space already is not an error: the link takes them there, and into its team (HRN-970).
	if role, err := st.Role(ctx, sp.ID, p.User.ID); err != nil {
		return err
	} else if role != "" {
		if err := s.joinInviteTeam(r, p, iv, sp.ID, now); err != nil {
			return err
		}
		httpx.WriteJSON(w, http.StatusOK, ref(role))
		return nil
	}
	if !valid(iv, now) {
		return httpx.ErrExpired
	}
	if iv.Kind == "email" {
		ok, err := s.ownsEmail(r, p, iv.Email)
		if err != nil {
			return err
		}
		if !ok {
			return httpx.New(http.StatusForbidden, "forbidden", "Приглашение отправлено на другой адрес: войдите как "+maskEmail(iv.Email)).
				With("reason", "email_mismatch").With("email", maskEmail(iv.Email))
		}
	}
	err = s.db.Tx(ctx, func(tx store.Store) error {
		if ok, err := tx.UseInvite(ctx, iv.ID, p.User.ID, now); err != nil {
			return err
		} else if !ok {
			return httpx.ErrExpired
		}
		if err := tx.AddMember(ctx, sp.ID, p.User.ID, iv.Role); err != nil {
			return err
		}
		if err := s.journal(ctx, tx, sp.ID, iv.CreatedBy, "member.add", p.User.ID, "", iv.Role); err != nil {
			return err
		}
		return addToInviteTeam(ctx, tx, iv.ID, sp.ID, p.User.ID, now)
	})
	if store.IsUnique(err) {
		// Accepted twice at once: the other request won, the person is in.
		httpx.WriteJSON(w, http.StatusOK, ref(iv.Role))
		return nil
	}
	if err != nil {
		return err
	}
	s.auth.Audit(ctx, p.User.ID, "invite_accepted", r, sp.ID+" "+iv.ID)
	s.events.PublishJSON(sp.ID, "members", struct{}{}, false)
	s.peopleChanged(ctx, sp.ID, events.KindInvites, "", false)
	s.peopleChanged(ctx, sp.ID, events.KindMembers, p.User.ID, false)
	httpx.WriteJSON(w, http.StatusOK, ref(iv.Role))
	return nil
}

// addToInviteTeam puts the person in the team of the invitation, if it still exists in the space: a team deleted
// since is no reason to refuse.
func addToInviteTeam(ctx context.Context, tx store.Store, inviteID, spaceID, userID string, now time.Time) error {
	teamID, err := tx.InviteTeam(ctx, inviteID)
	if err != nil || teamID == "" {
		return err
	}
	if t, err := tx.TeamByID(ctx, teamID); err == nil && t.SpaceID == spaceID {
		return tx.AddTeamMember(ctx, t.ID, userID, false, now)
	} else if err != nil && !errors.Is(err, store.ErrNotFound) {
		return err
	}
	return nil
}

// joinInviteTeam handles a live invitation opened by someone already in its space: they go into its team, and an
// email invitation meant for them is spent so it leaves "awaiting". One for another address changes nothing.
func (s *Service) joinInviteTeam(r *http.Request, p *auth.Principal, iv store.Invite, spaceID string, now time.Time) error {
	if !valid(iv, now) {
		return nil
	}
	if iv.Kind == "email" {
		if ok, err := s.ownsEmail(r, p, iv.Email); err != nil || !ok {
			return err
		}
	}
	ctx := r.Context()
	err := s.db.Tx(ctx, func(tx store.Store) error {
		if iv.Kind == "email" {
			if _, err := tx.UseInvite(ctx, iv.ID, p.User.ID, now); err != nil {
				return err
			}
		}
		return addToInviteTeam(ctx, tx, iv.ID, spaceID, p.User.ID, now)
	})
	if err != nil {
		return err
	}
	s.events.PublishJSON(spaceID, "members", struct{}{}, false)
	s.peopleChanged(r.Context(), spaceID, events.KindInvites, "", false)
	s.peopleChanged(r.Context(), spaceID, events.KindMembers, p.User.ID, false)
	return nil
}

// ownsEmail says whether the signed-in person has proved the address: an email invitation is a promise to that
// mailbox, so an account whose email nobody verified (Yandex ID) cannot use it.
func (s *Service) ownsEmail(r *http.Request, p *auth.Principal, email string) (bool, error) {
	if p.User.Email != email {
		return false, nil
	}
	ids, err := s.db.S().IdentitiesByUser(r.Context(), p.User.ID)
	if err != nil {
		return false, err
	}
	for _, i := range ids {
		if i.EmailVerified && i.Email == email {
			return true, nil
		}
	}
	return false, nil
}

func truncateForMessage(s string) string {
	r := []rune(strings.TrimSpace(s))
	if len(r) > 40 {
		return string(r[:40]) + "…"
	}
	return string(r)
}
