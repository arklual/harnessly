package codexaccounts

import (
	"errors"
	"os"
	"path/filepath"
	"testing"
)

func write(t *testing.T, path, text string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(text), 0o600); err != nil {
		t.Fatal(err)
	}
}

func read(t *testing.T, path string) string {
	t.Helper()
	b, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

func TestAnAccountsHomeSharesEverythingButTheSignIn(t *testing.T) {
	dir := t.TempDir()
	main := filepath.Join(dir, "home", ".codex")
	write(t, filepath.Join(main, "auth.json"), `{"main":true}`)
	write(t, filepath.Join(main, "config.toml"), "model = \"x\"\n")
	write(t, filepath.Join(main, "sessions", "2026", "a.jsonl"), "{}\n")
	write(t, filepath.Join(main, "state_5.sqlite"), "db")
	write(t, filepath.Join(main, "state_5.sqlite-wal"), "wal")
	s := &Store{Dir: filepath.Join(dir, "data"), Main: main}

	a, err := s.Add("  Вторая   подписка ")
	if err != nil || a.Name != "Вторая подписка" || !idRe.MatchString(a.ID) {
		t.Fatalf("%+v %v", a, err)
	}
	home := s.Home(a.ID)
	// The sign-in is the account's own: not there until the person signs in, and never the main one.
	if _, err := os.Lstat(filepath.Join(home, "auth.json")); !errors.Is(err, os.ErrNotExist) || s.SignedIn(a.ID) {
		t.Fatalf("a new account has a sign-in: %v", err)
	}
	// A database's side files are not linked: they are found through the database's own link.
	if _, err := os.Lstat(filepath.Join(home, "state_5.sqlite-wal")); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("a wal file was linked: %v", err)
	}
	for _, name := range []string{"config.toml", "sessions", "state_5.sqlite"} {
		if st, err := os.Lstat(filepath.Join(home, name)); err != nil || st.Mode()&os.ModeSymlink == 0 {
			t.Fatalf("%s is not a link: %v", name, err)
		}
	}
	// What a chat on the account writes lands in the main home, and the other way round.
	write(t, filepath.Join(home, "sessions", "2026", "b.jsonl"), "{}\n")
	if read(t, filepath.Join(main, "sessions", "2026", "b.jsonl")) != "{}\n" || read(t, filepath.Join(home, "config.toml")) != "model = \"x\"\n" {
		t.Fatal("the home is not shared")
	}

	// The account signs in; the main sign-in is untouched.
	write(t, s.AuthFile(a.ID), `{"second":true}`)
	if !s.SignedIn(a.ID) || read(t, filepath.Join(main, "auth.json")) != `{"main":true}` {
		t.Fatal("the sign-ins are not apart")
	}

	// The CLI adds an entry to the main home and drops another: the next launch has the one and not the other.
	write(t, filepath.Join(main, "skills", "x", "SKILL.md"), "# x\n")
	if err := os.Remove(filepath.Join(main, "state_5.sqlite")); err != nil {
		t.Fatal(err)
	}
	if err := s.Sync(a.ID); err != nil {
		t.Fatal(err)
	}
	if read(t, filepath.Join(home, "skills", "x", "SKILL.md")) != "# x\n" {
		t.Fatal("a new entry was not linked")
	}
	if _, err := os.Lstat(filepath.Join(home, "state_5.sqlite")); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("a dead link was kept: %v", err)
	}
	if read(t, s.AuthFile(a.ID)) != `{"second":true}` {
		t.Fatal("a sync touched the sign-in")
	}

	// Names: no empty one, no second of the same.
	if _, err := s.Add("вторая подписка"); !errors.Is(err, ErrBadName) {
		t.Fatalf("%v", err)
	}
	if _, err := s.Rename(a.ID, " "); !errors.Is(err, ErrBadName) {
		t.Fatalf("%v", err)
	}
	if r, err := s.Rename(a.ID, "Рабочая"); err != nil || r.Name != "Рабочая" {
		t.Fatalf("%+v %v", r, err)
	}
	if list, err := s.List(); err != nil || len(list) != 1 || list[0].Name != "Рабочая" {
		t.Fatalf("%+v %v", list, err)
	}

	// Removing an account takes its sign-in and its links, and nothing of the main home.
	if err := s.Remove(a.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(home); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("the home is still there: %v", err)
	}
	if read(t, filepath.Join(main, "sessions", "2026", "b.jsonl")) != "{}\n" || read(t, filepath.Join(main, "config.toml")) == "" ||
		read(t, filepath.Join(main, "auth.json")) != `{"main":true}` {
		t.Fatal("removing an account took something of the main home")
	}
	if err := s.Remove(a.ID); !errors.Is(err, ErrNotFound) {
		t.Fatalf("%v", err)
	}
	if err := s.Sync("../x"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("%v", err)
	}
}
