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

type noLogins struct{ wire.LoginSource }

func TestTheSignInOfAnAccountRunsInItsHomeAndTakesNoKey(t *testing.T) {
	dir, main := t.TempDir(), filepath.Join(t.TempDir(), ".codex")
	if err := os.MkdirAll(main, 0o700); err != nil {
		t.Fatal(err)
	}
	st := &codexaccounts.Store{Dir: dir, Main: main}
	a, err := st.Add("Второй")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { providers.SetCodexLogins(nil) })
	var homes []string
	told := 0
	h := &codexLoginFlows{store: st, changed: func() { told++ },
		make: func(home string, changed func(wire.Provider)) wire.LoginSource {
			homes = append(homes, home)
			changed(wire.ProviderCodex)
			return noLogins{}
		}}
	src, ok := h.of(wire.ProviderCodex, a.ID)
	if !ok || len(homes) != 1 || homes[0] != st.Home(a.ID) || told != 1 {
		t.Fatalf("%v %v %d", ok, homes, told)
	}
	if err := src.SaveAPIKey(t.Context(), wire.ProviderCodex, "k"); err != wire.ErrLoginUnsupported {
		t.Fatalf("an account took an API key: %v", err)
	}
	// The same account is the same service; another CLI and an unknown account have none.
	if _, ok := h.of(wire.ProviderCodex, a.ID); !ok || len(homes) != 1 {
		t.Fatalf("a second service for one account: %v", homes)
	}
	if _, ok := h.of(wire.ProviderClaude, a.ID); ok {
		t.Fatal("Claude has no accounts here")
	}
	if _, ok := h.of(wire.ProviderCodex, "../../etc"); ok {
		t.Fatal("an account the registry does not have")
	}
	if _, ok := (&codexLoginFlows{store: st}).of(wire.ProviderCodex, a.ID); ok {
		t.Fatal("a runtime that cannot sign in answered")
	}
}
