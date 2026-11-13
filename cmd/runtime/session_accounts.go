package main

import (
	"path/filepath"
	"sync"

	"github.com/ly-solutions/harnessly/internal/agent"
	"github.com/ly-solutions/harnessly/internal/providers"
	"github.com/ly-solutions/harnessly/internal/sessionaccounts"
	"github.com/ly-solutions/harnessly/internal/wire"
)

// The account each agent session ran on (HRN-1352), kept beside the conversations of the data folder: the report of
// spend reads it, the conversations write it. One store a folder, so that what a launch notes the report sees at once.

var sessionAccountStores sync.Map

func sessionAccountsOf(dataDir string) *sessionaccounts.Store {
	path := filepath.Join(dataDir, "v2", "session-accounts.jsonl")
	s, _ := sessionAccountStores.LoadOrStore(path, &sessionaccounts.Store{Path: path})
	return s.(*sessionaccounts.Store)
}

// noteSessionAccount is convo.Deps.SessionAccount: the session is counted to the profile it was started on, under the
// name the profile has now (an account's name, or the vendor's for a key typed before accounts).
func noteSessionAccount(dataDir string) func(wire.Provider, string, string) {
	store := sessionAccountsOf(dataDir)
	return func(p wire.Provider, session, profile string) {
		label := profile
		if pr, ok := providers.Find(profile); ok && pr.Label != "" {
			label = pr.Label
		}
		if err := store.Note(string(p), session, profile, label); err != nil {
			agent.Log("warn", "usage: the account of a session was not noted", agent.F{K: "error", V: err.Error()})
		}
	}
}

// accountOfSession is usagereport.Config.AccountOf: the name noted for the session, "" for one nobody noted.
func accountOfSession(dataDir string) func(provider, session string) string {
	store := sessionAccountsOf(dataDir)
	return func(provider, session string) string {
		e, _ := store.Of(provider, session)
		return e.Label
	}
}
