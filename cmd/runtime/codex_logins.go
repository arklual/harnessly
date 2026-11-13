package main

import (
	"strings"
	"sync/atomic"

	"github.com/ly-solutions/harnessly/internal/codexaccounts"
	"github.com/ly-solutions/harnessly/internal/providers"
	"github.com/ly-solutions/harnessly/internal/wire"
)

// One more sign-in of the Codex CLI (HRN-1331) is a profile a Codex chat starts on: the CLI itself, with the home of
// that sign-in (internal/codexaccounts) in place of the main one. It has no provider and no key of its own; its models
// are the ones of a ChatGPT plan. The profiles are made again from the registry whenever it changes.

// codexLoginPrefix starts the id of the profile of a sign-in: «cx-» and the account's id.
const codexLoginPrefix = "cx-"

// codexLoginStore is the registry of this runtime's data folder, set once the runtime knows its folders.
var codexLoginStore atomic.Pointer[codexaccounts.Store]

func codexLoginProfileID(account string) string { return codexLoginPrefix + account }

// codexLoginProfile is the launch profile of a sign-in; ok is false when the plan's models are not known here.
func codexLoginProfile(st *codexaccounts.Store, a codexaccounts.Account) (providers.Preset, bool) {
	plan, ok := providers.Find("gpt")
	if !ok || len(plan.Models) == 0 {
		return providers.Preset{}, false
	}
	return providers.Preset{ID: codexLoginProfileID(a.ID), Label: a.Name, Vendor: wire.VendorGPT, Via: wire.ProviderCodex,
		BaseURL: plan.BaseURL, Host: plan.Host, Hint: "Через Codex: ещё один вход по подписке ChatGPT",
		Models: plan.Models, Small: plan.Small, Test: plan.Test, Home: st.Home(a.ID)}, true
}

// syncCodexLoginProfiles makes the launch profiles of the registry's sign-ins again.
func syncCodexLoginProfiles(st *codexaccounts.Store) {
	list, err := st.List()
	if err != nil {
		return
	}
	var out []providers.Preset
	for _, a := range list {
		if p, ok := codexLoginProfile(st, a); ok {
			out = append(out, p)
		}
	}
	providers.SetCodexLogins(out)
}

// syncCodexLoginHome brings the home of a sign-in's profile up to date with the main home before a chat starts in it
// (providers.Launcher.SyncHome). A profile that is no sign-in, or a runtime without the registry, has nothing to do.
func syncCodexLoginHome(profile string) error {
	st := codexLoginStore.Load()
	id, ok := strings.CutPrefix(profile, codexLoginPrefix)
	if st == nil || !ok {
		return nil
	}
	return st.Sync(id)
}
