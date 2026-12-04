package dot

import (
	"context"
	"strings"
	"time"
)

// HRN-1916. An urgent message of Dot goes to the person twice: into the bell of the hub and, the same short text, into
// their own Telegram, which the hub reaches through their Telegram connection's holder, so it rings while the laptop
// sleeps. An alarm that wakes with no machine of the person on line is urgent by itself; a worker reports the outcome
// "urgent" by UrgentRule.

// UrgentRule is when a worker marks its message urgent; the worker's prompt carries it.
const UrgentRule = `outcome "urgent" только если: до события 3 часа или меньше, красный main, или горит обещание человека ` +
	`(срок сегодня, его ждут). Тогда то же короткое сообщение уйдёт ему в Telegram. Всё остальное — не "urgent".`

// telegramWait bounds the push: the holder answers in seconds, the alarm ticker must not wait for a stuck one.
const telegramWait = 20 * time.Second

// ringUrgent rings the bell and pushes the text to Telegram; it reports whether Telegram took it (the message's
// TelegramSentAt), the bell is the hub's own and never fails the push.
func (s *Service) ringUrgent(ctx context.Context, userID, key, title, body string) bool {
	if s.d.Bell != nil {
		if u, err := s.d.DB.S().UserByID(ctx, userID); err == nil {
			s.d.Bell(ctx, userID, u.Email, "sparkles", key, title, body, "/dot")
		}
	}
	if s.d.Telegram == nil {
		return false
	}
	tctx, cancel := context.WithTimeout(ctx, telegramWait)
	defer cancel()
	return s.d.Telegram(tctx, userID, telegramText(title, body))
}

// telegramText is the push: the title on its own line unless the text already starts with it.
func telegramText(title, body string) string {
	title, body = strings.TrimSpace(title), strings.TrimSpace(body)
	if title == "" || title == "Дот" || strings.HasPrefix(body, title) {
		return body
	}
	return title + "\n" + body
}
