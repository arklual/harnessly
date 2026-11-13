package main

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/ly-solutions/harnessly/internal/codexaccounts"
	"github.com/ly-solutions/harnessly/internal/providers"
	"github.com/ly-solutions/harnessly/internal/wire"
)

func TestASignInOfCodexIsALaunchProfileWithItsHome(t *testing.T) {
	dir, main := t.TempDir(), filepath.Join(t.TempDir(), ".codex")
	if err := os.MkdirAll(main, 0o700); err != nil {
		t.Fatal(err)
	}
	st := &codexaccounts.Store{Dir: dir, Main: main}
	a, err := st.Add("Второй")
	if err != nil {
		t.Fatal(err)
	}
	syncCodexLoginProfiles(st)
	t.Cleanup(func() { providers.SetCodexLogins(nil); codexLoginStore.Store(nil) })
	p, ok := providers.Find(codexLoginProfileID(a.ID))
	plan, _ := providers.Find("gpt")
	if !ok || p.Via != wire.ProviderCodex || p.Home != st.Home(a.ID) || p.Label != "Второй" || len(p.Models) != len(plan.Models) {
		t.Fatalf("%+v %v", p, ok)
	}

	// Before a chat starts, the home gains what the main one gained since.
	codexLoginStore.Store(st)
	if err := os.WriteFile(filepath.Join(main, "config.toml"), []byte("model = \"x\"\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := syncCodexLoginHome(p.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(st.Home(a.ID), "config.toml")); err != nil {
		t.Fatalf("the home was not brought up to date: %v", err)
	}
	if err := syncCodexLoginHome("xai"); err != nil {
		t.Fatalf("a profile that is no sign-in: %v", err)
	}

	// A removed sign-in is no profile any more.
	if err := st.Remove(a.ID); err != nil {
		t.Fatal(err)
	}
	syncCodexLoginProfiles(st)
	if _, ok := providers.Find(p.ID); ok {
		t.Fatal("the profile of a removed sign-in stayed")
	}
}
