package push

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"sync"
	"time"
)

// SubscriptionsFile is the browsers' push subscriptions in the data folder.
const SubscriptionsFile = "push-subscriptions.json"

// VisibilityTTL: a device that has not said it is visible for this long counts as not looked at.
const VisibilityTTL = 60 * time.Second

// Subscription is one browser's push subscription, with the device that made it.
type Subscription struct {
	Endpoint string `json:"endpoint"`
	Keys     struct {
		P256dh string `json:"p256dh"`
		Auth   string `json:"auth"`
	} `json:"keys"`
	DeviceID string `json:"deviceId,omitempty"`
	Mobile   *bool  `json:"mobile,omitempty"`

	raw json.RawMessage
}

// Store reads and edits the subscriptions file and remembers which devices are on screen. The file is also written by
// the page's subscribe route; writes replace it whole.
type Store struct {
	Dir string
	Now func() time.Time

	mu      sync.Mutex
	visible map[string]time.Time
}

func (s *Store) now() time.Time {
	if s.Now != nil {
		return s.Now()
	}
	return time.Now()
}

func (s *Store) path() string { return filepath.Join(s.Dir, SubscriptionsFile) }

func (s *Store) read() []Subscription {
	raw, err := os.ReadFile(s.path())
	if err != nil {
		return nil
	}
	var items []json.RawMessage
	if json.Unmarshal(raw, &items) != nil {
		return nil
	}
	out := make([]Subscription, 0, len(items))
	for _, it := range items {
		var sub Subscription
		if json.Unmarshal(it, &sub) != nil {
			continue
		}
		sub.raw = it
		out = append(out, sub)
	}
	return out
}

// Subscriptions are every stored subscription; none when the file is missing or unreadable.
func (s *Store) Subscriptions() []Subscription {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.read()
}

// Remove drops the subscriptions of an endpoint (one the push service said is gone); the others are written back as
// they were, two-space indented like the page's writer.
func (s *Store) Remove(endpoint string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	subs := s.read()
	kept := make([]json.RawMessage, 0, len(subs))
	for _, sub := range subs {
		if sub.Endpoint != endpoint {
			kept = append(kept, sub.raw)
		}
	}
	if len(kept) == len(subs) {
		return nil
	}
	var b bytes.Buffer
	enc := json.NewEncoder(&b)
	enc.SetEscapeHTML(false)
	enc.SetIndent("", "  ")
	if err := enc.Encode(kept); err != nil {
		return err
	}
	if err := os.MkdirAll(s.Dir, 0o700); err != nil {
		return err
	}
	tmp := s.path() + ".tmp"
	if err := os.WriteFile(tmp, bytes.TrimSuffix(b.Bytes(), []byte("\n")), 0o600); err != nil {
		_ = os.Remove(tmp)
		return err
	}
	if err := os.Rename(tmp, s.path()); err != nil {
		_ = os.Remove(tmp)
		return err
	}
	return nil
}

// MarkVisible: the device shows the app now.
func (s *Store) MarkVisible(deviceID string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.visible == nil {
		s.visible = map[string]time.Time{}
	}
	s.visible[deviceID] = s.now()
}

// MarkHidden: the device hid the app.
func (s *Store) MarkHidden(deviceID string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	delete(s.visible, deviceID)
}

// Visible are the devices seen on screen within VisibilityTTL.
func (s *Store) Visible() map[string]bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := s.now()
	out := map[string]bool{}
	for id, seen := range s.visible {
		if now.Sub(seen) > VisibilityTTL {
			delete(s.visible, id)
			continue
		}
		out[id] = true
	}
	return out
}

// SelectTargets: while someone has the app open on a device, only that device is notified (its page turns the push into
// a toast and the phone in the pocket stays quiet); nobody looking, every device is.
func SelectTargets(subs []Subscription, visible map[string]bool) []Subscription {
	if len(visible) == 0 {
		return subs
	}
	var watching []Subscription
	for _, s := range subs {
		if s.DeviceID != "" && visible[s.DeviceID] {
			watching = append(watching, s)
		}
	}
	if len(watching) > 0 {
		return watching
	}
	return subs
}
