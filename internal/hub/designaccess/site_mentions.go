package designaccess

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/ly-solutions/harnessly/internal/hub/store"
)

// A comment on a site board (HRN-1764) is heard of: the hub saved it (site/comments, an edit route), so it rings
//   - each person the comment calls by @, whether or not the project is open to them: the link opens the board on the
//     thread for whoever may see it, and the «no access» page with its request button for anyone else (the request
//     then rings those who run the access, noticeRequest);
//   - on a reply, everyone who wrote in its thread before (the design open to them);
//   - the owner and everyone who may edit the project, called or not.
// Never the author, and each person once.

const siteMentionsMax = 10

// answerRecorder keeps what an edit answered, so the hub can read the saved comment before passing it on.
type answerRecorder struct {
	http.ResponseWriter
	status int
	body   bytes.Buffer
}

func (a *answerRecorder) WriteHeader(code int) { a.status = code }

func (a *answerRecorder) Write(b []byte) (int, error) { return a.body.Write(b) }

func (a *answerRecorder) flush() {
	if a.status == 0 {
		a.status = http.StatusOK
	}
	a.ResponseWriter.WriteHeader(a.status)
	_, _ = a.ResponseWriter.Write(a.body.Bytes())
}

type siteMentioned struct {
	ID       string `json:"id"`
	Board    string `json:"board"`
	Text     string `json:"text"`
	Parent   string `json:"parent"`
	By       struct{ Name, Email string }
	Mentions []struct {
		Name  string `json:"name"`
		Email string `json:"email"`
	} `json:"mentions"`
	// ThreadBy are the people who wrote in the thread before, on a reply.
	ThreadBy []struct {
		Email string `json:"email"`
	} `json:"threadBy"`
}

func (s *Service) ringSiteMentions(t *txn, p project, m store.Machine, projectID, author string, rec *answerRecorder, noun string) {
	if rec.status != http.StatusOK || (s.bell == nil && s.notice == nil) {
		return
	}
	var c siteMentioned
	if json.Unmarshal(rec.body.Bytes(), &c) != nil || c.ID == "" {
		return
	}
	text := strings.TrimSpace(c.Text)
	if utf8.RuneCountInString(text) > 140 {
		text = string([]rune(text)[:139]) + "…"
	}
	thread := c.ID
	if c.Parent != "" {
		thread = c.Parent
	}
	link := s.pageURL(projectID, "") + "?comment=" + url.QueryEscape(thread)
	who := c.By.Name
	if who == "" {
		who = "Кто-то"
	}
	body := who + ": " + text
	seen := map[string]bool{normEmail(author): true}
	for i, mt := range c.Mentions {
		if i == siteMentionsMax {
			break
		}
		email := normEmail(mt.Email)
		if email == "" || !strings.Contains(email, "@") || seen[email] {
			continue
		}
		seen[email] = true
		// The text stays with those the project is open to: anyone else learns only who called them and where to ask.
		say := body
		if f, err := t.fold(p, email); err != nil || f.Role == "" {
			say = who + " позвал(а) вас в комментарии. Чтобы прочитать, запросите доступ по ссылке"
		}
		s.send(m.ID, email, "mention:"+projectID+":"+c.ID, "Вас упомянули в комментарии к "+noun, say, link)
	}
	// A reply reaches everyone who wrote in its thread, whatever their role: they are in the talk.
	for _, by := range c.ThreadBy {
		email := normEmail(by.Email)
		if email == "" || seen[email] {
			continue
		}
		seen[email] = true
		if f, err := t.fold(p, email); err != nil || f.Role == "" {
			continue
		}
		s.send(m.ID, email, "reply:"+projectID+":"+c.ID, "Ответ в обсуждении", body, link)
	}
	for _, email := range siteEditors(t, p, projectID) {
		if seen[email] {
			continue
		}
		seen[email] = true
		s.send(m.ID, email, "comment:"+projectID+":"+c.ID, "Новый комментарий к "+noun, body, link)
	}
}

// siteEditors are the owner and the people who may edit the project now (their grant has not run out).
func siteEditors(t *txn, p project, projectID string) []string {
	out := []string{}
	if p.Owner != "" {
		out = append(out, normEmail(p.Owner))
	}
	people, err := t.members(projectID)
	if err != nil {
		return out
	}
	for _, mb := range people {
		if live(mb.Expires, t.now) && (mb.Role == roleEdit || mb.Role == roleManage) {
			out = append(out, normEmail(mb.Email))
		}
	}
	return out
}

// ringGuestComment tells the owner and the editors of a design of a comment left over a guest link (HRN-1917): the
// gateway kept it in the hub and nobody heard of it until they opened the design.
func (s *Service) ringGuestComment(m store.Machine, l *shareTarget, c guestComment, author string) {
	if (s.bell == nil && s.notice == nil) || l == nil {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), noticeTimeout)
	defer cancel()
	t, err := s.read(ctx, m)
	if err != nil {
		return
	}
	p, _, err := t.effective(l.Project)
	if err != nil {
		return
	}
	if p.Owner == "" && m.CreatedBy != "" {
		if owner, err := s.db.S().UserByID(ctx, m.CreatedBy); err == nil {
			p.Owner = owner.Email
		}
	}
	text := strings.TrimSpace(c.Text)
	if utf8.RuneCountInString(text) > 140 {
		text = string([]rune(text)[:139]) + "…"
	}
	who := strings.TrimSpace(c.Name)
	if who == "" {
		who = "Гость"
	}
	link := s.pageURL(l.Project, "")
	if c.Board != "" {
		link += "?page=" + url.QueryEscape(c.Board)
	}
	key := "guest-comment:" + l.Project + ":" + strconv.FormatInt(c.ID, 10)
	seen := map[string]bool{author: author != ""}
	for _, email := range siteEditors(t, p, l.Project) {
		if seen[email] {
			continue
		}
		seen[email] = true
		s.send(m.ID, email, key, "Комментарий по гостевой ссылке", who+": "+text, link)
	}
}
