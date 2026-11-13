// Package sessionaccounts remembers which account of a provider each agent session ran on (HRN-1352): the report of
// spend says how much went to every account, and a transcript does not say whose key paid for it. The runtime notes the
// account when it learns the agent's session; a session nobody noted (one from before this was kept, or one on the
// CLI's own sign-in) has no account.
package sessionaccounts

import (
	"bufio"
	"encoding/json"
	"os"
	"path/filepath"
	"sync"
	"time"
)

// Entry is the account a session ran on: the launch profile it was started with and the name the person saw then.
type Entry struct {
	Provider string `json:"provider"`
	Session  string `json:"session"`
	Account  string `json:"account"`
	Label    string `json:"label"`
	At       int64  `json:"at"`
}

// Store keeps the entries in one file, a line each, added to and never rewritten; the last line of a session wins.
type Store struct {
	Path string
	// Now is the clock (tests move it); nil is the real one.
	Now func() time.Time

	mu     sync.Mutex
	loaded bool
	by     map[string]Entry
}

func key(provider, session string) string { return provider + ":" + session }

func (s *Store) load() {
	if s.loaded {
		return
	}
	s.loaded, s.by = true, map[string]Entry{}
	f, err := os.Open(s.Path)
	if err != nil {
		return
	}
	defer f.Close()
	sc := bufio.NewScanner(f)
	for sc.Scan() {
		var e Entry
		// A line cut short by a stop of the machine is left out; the ones around it stand.
		if json.Unmarshal(sc.Bytes(), &e) == nil && e.Provider != "" && e.Session != "" && e.Account != "" {
			s.by[key(e.Provider, e.Session)] = e
		}
	}
}

// Note says the session ran on the account. Saying the same again writes nothing.
func (s *Store) Note(provider, session, account, label string) error {
	if provider == "" || session == "" || account == "" {
		return nil
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.load()
	if had, ok := s.by[key(provider, session)]; ok && had.Account == account && had.Label == label {
		return nil
	}
	now := time.Now
	if s.Now != nil {
		now = s.Now
	}
	e := Entry{Provider: provider, Session: session, Account: account, Label: label, At: now().UnixMilli()}
	line, err := json.Marshal(e)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(s.Path), 0o700); err != nil {
		return err
	}
	f, err := os.OpenFile(s.Path, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600)
	if err != nil {
		return err
	}
	if _, err = f.Write(append(line, '\n')); err != nil {
		f.Close()
		return err
	}
	if err = f.Close(); err != nil {
		return err
	}
	s.by[key(provider, session)] = e
	return nil
}

// Of is the account the session ran on; ok is false for a session nobody noted.
func (s *Store) Of(provider, session string) (Entry, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.load()
	e, ok := s.by[key(provider, session)]
	return e, ok
}
