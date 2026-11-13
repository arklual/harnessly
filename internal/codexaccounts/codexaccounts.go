// Package codexaccounts keeps more than one sign-in of the Codex CLI on a machine (HRN-1331). Codex keeps its sign-in
// in $CODEX_HOME/auth.json and renews it there itself, so a second sign-in is a second home. Everything else of a home
// (the configuration, the sessions, the skills, the prompts, the CLI's own state) stays one for all the sign-ins: an
// account's home is a folder whose only own file is auth.json, and every other entry is a symbolic link to the entry
// of the same name in the main home. The links are made again before a launch (Sync), because the CLI adds entries to
// its home as it goes.
package codexaccounts

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"sync"
	"unicode/utf8"
)

// own are the entries of a home that are a sign-in's own and are never linked.
var own = []string{"auth.json"}

// MaxAccounts caps the sign-ins of a machine; MaxName a name's length in runes.
const (
	MaxAccounts = 8
	MaxName     = 60
)

var idRe = regexp.MustCompile(`^[a-z0-9]{6,16}$`)

// The refusals the caller is told.
var (
	ErrNotFound = errors.New("codexaccounts: no such account")
	ErrTooMany  = errors.New("codexaccounts: too many accounts")
	ErrBadName  = errors.New("codexaccounts: the name is empty, too long or taken")
)

// Account is one more sign-in of Codex beside the main one (the main one is the CLI's own home and is not listed).
type Account struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

// Store keeps the accounts of a data folder. Main is the CLI's own home (~/.codex or $CODEX_HOME).
type Store struct {
	// Dir is the runtime's data folder: the list is <Dir>/v2/codex-accounts.json, a home <Dir>/codex-accounts/<id>.
	Dir  string
	Main string

	mu sync.Mutex
}

func (s *Store) file() string { return filepath.Join(s.Dir, "v2", "codex-accounts.json") }

// Home is the CODEX_HOME of an account.
func (s *Store) Home(id string) string { return filepath.Join(s.Dir, "codex-accounts", id) }

// AuthFile is the auth.json of an account.
func (s *Store) AuthFile(id string) string { return filepath.Join(s.Home(id), "auth.json") }

func (s *Store) read() ([]Account, error) {
	raw, err := os.ReadFile(s.file())
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var list []Account
	if err := json.Unmarshal(raw, &list); err != nil {
		return nil, err
	}
	return slices.DeleteFunc(list, func(a Account) bool { return !idRe.MatchString(a.ID) }), nil
}

func (s *Store) write(list []Account) error {
	raw, err := json.Marshal(list)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(s.file()), 0o700); err != nil {
		return err
	}
	tmp := s.file() + ".tmp"
	if err := os.WriteFile(tmp, raw, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, s.file())
}

// List is the accounts in the order they were added.
func (s *Store) List() ([]Account, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.read()
}

// cleanName is a name as it is kept; ok is false for one that is not taken.
func cleanName(name string, others []Account, self string) (string, bool) {
	name = strings.Join(strings.Fields(name), " ")
	if name == "" || utf8.RuneCountInString(name) > MaxName {
		return "", false
	}
	for _, a := range others {
		if a.ID != self && strings.EqualFold(a.Name, name) {
			return "", false
		}
	}
	return name, true
}

// Add makes an account and its home (not signed in yet).
func (s *Store) Add(name string) (Account, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	list, err := s.read()
	if err != nil {
		return Account{}, err
	}
	if len(list) >= MaxAccounts {
		return Account{}, ErrTooMany
	}
	name, ok := cleanName(name, list, "")
	if !ok {
		return Account{}, ErrBadName
	}
	b := make([]byte, 5)
	if _, err := rand.Read(b); err != nil {
		return Account{}, err
	}
	a := Account{ID: hex.EncodeToString(b), Name: name}
	if err := s.sync(a.ID); err != nil {
		return Account{}, err
	}
	return a, s.write(append(list, a))
}

// Rename gives an account another name.
func (s *Store) Rename(id, name string) (Account, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	list, err := s.read()
	if err != nil {
		return Account{}, err
	}
	i := slices.IndexFunc(list, func(a Account) bool { return a.ID == id })
	if i < 0 {
		return Account{}, ErrNotFound
	}
	name, ok := cleanName(name, list, id)
	if !ok {
		return Account{}, ErrBadName
	}
	list[i].Name = name
	return list[i], s.write(list)
}

// Remove forgets an account and takes its home away: its sign-in and the links, never what the links point at.
func (s *Store) Remove(id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	list, err := s.read()
	if err != nil {
		return err
	}
	i := slices.IndexFunc(list, func(a Account) bool { return a.ID == id })
	if i < 0 {
		return ErrNotFound
	}
	if err := s.write(slices.Delete(list, i, i+1)); err != nil {
		return err
	}
	return removeHome(s.Home(id))
}

// removeHome removes a home entry by entry without following a link: os.RemoveAll does not follow them either, but an
// entry the CLI made for itself there (a real folder) is removed whole, which is what is wanted.
func removeHome(home string) error {
	ents, err := os.ReadDir(home)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	for _, e := range ents {
		p := filepath.Join(home, e.Name())
		if e.Type()&os.ModeSymlink != 0 {
			if err := os.Remove(p); err != nil {
				return err
			}
			continue
		}
		if err := os.RemoveAll(p); err != nil {
			return err
		}
	}
	return os.Remove(home)
}

// Sync makes the links of an account's home again: one for every entry of the main home that the account does not
// have, and none that points at an entry the main home lost. What is in the account's home for real (its sign-in, a
// file the CLI wrote there) is left as it is. It is called before every launch on the account.
func (s *Store) Sync(id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if !idRe.MatchString(id) {
		return ErrNotFound
	}
	return s.sync(id)
}

func (s *Store) sync(id string) error {
	home := s.Home(id)
	if err := os.MkdirAll(home, 0o700); err != nil {
		return err
	}
	main, err := os.ReadDir(s.Main)
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		return err
	}
	for _, e := range main {
		name := e.Name()
		if slices.Contains(own, name) || transient(name) {
			continue
		}
		link, target := filepath.Join(home, name), filepath.Join(s.Main, name)
		if _, err := os.Lstat(link); err == nil {
			continue
		} else if !errors.Is(err, os.ErrNotExist) {
			return err
		}
		if err := os.Symlink(target, link); err != nil && !errors.Is(err, os.ErrExist) {
			return err
		}
	}
	mine, err := os.ReadDir(home)
	if err != nil {
		return err
	}
	for _, e := range mine {
		if e.Type()&os.ModeSymlink == 0 {
			continue
		}
		p := filepath.Join(home, e.Name())
		if _, err := os.Stat(p); errors.Is(err, os.ErrNotExist) {
			_ = os.Remove(p) // the main home lost it
		}
	}
	return nil
}

// transient says whether an entry of the main home is a file a database keeps beside itself while it is open: it is
// found through the link of the database (SQLite names it after the database's real path), and a link of its own
// would outlive it.
func transient(name string) bool {
	return strings.HasSuffix(name, "-wal") || strings.HasSuffix(name, "-shm") || strings.HasSuffix(name, "-journal") || strings.HasSuffix(name, ".tmp")
}

// SignedIn says whether an account's home has a sign-in.
func (s *Store) SignedIn(id string) bool {
	st, err := os.Stat(s.AuthFile(id))
	return err == nil && st.Mode().IsRegular() && st.Size() > 2
}
