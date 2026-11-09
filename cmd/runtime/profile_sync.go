package main

import (
	"context"
	"log/slog"
	"os"
	"strings"

	"github.com/ly-solutions/harnessly/internal/agent"
	"github.com/ly-solutions/harnessly/internal/profilesync"
	"github.com/ly-solutions/harnessly/internal/storelink"
)

// profileSyncOn: the person's Claude profile syncs through the hub (RUNTIME_PROFILE_SYNC=hub, set by the machine's
// profile when profileSync: hub). Off, design-sync's profile agents keep it, as before.
func profileSyncOn() bool {
	return strings.EqualFold(strings.TrimSpace(os.Getenv("RUNTIME_PROFILE_SYNC")), "hub")
}

// startProfileSync keeps the person's Claude profile (HOME's .claude) in step with their room in the hub's store
// (internal/profilesync, HRN-883): only under a hub, with the room key from the hub's safe.
func startProfileSync(ctx context.Context, l *storelink.Link, dataDir string) func() {
	if !profileSyncOn() || l == nil || l.Kind() != storelink.KindHub {
		return func() {}
	}
	home, err := os.UserHomeDir()
	if err != nil || home == "" || home == "/" {
		slog.Warn("profile: no HOME to sync", "err", err)
		return func() {}
	}
	var workspace string
	for _, k := range []string{"RUNTIME_PROFILE_WORKSPACE", "RUNTIME_WORKSPACE", "TICKSLY_WORKSPACE"} {
		if workspace = os.Getenv(k); workspace != "" {
			break
		}
	}
	run, stop := context.WithCancel(ctx)
	done := make(chan struct{})
	go func() {
		defer close(done)
		profilesync.Run(run, profilesync.Options{Home: home, Workspace: workspace, Claude: os.Getenv("RUNTIME_PROFILE_CLAUDE"),
			Safe:   agent.LocalSafe{DataDir: dataDir, TokenHeader: os.Getenv("RUNTIME_AGENT_TOKEN_HEADER")},
			Folder: agent.SafeOwnFolder, Link: l, Log: slog.Default()})
	}()
	return func() {
		stop()
		<-done
	}
}
