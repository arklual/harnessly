// Package docs carries the documentation in the binary, so a machine with no source checkout and no network has it: the
// `harnessly app docs` command reads it for an agent, the runtime's page shows it to a person.
package docs

import "embed"

// Guide holds the guide for authors of apps (build-apps/) and the reference it leans on, with the example packages.
//
//go:embed all:build-apps apps.md all:apps
var Guide embed.FS
