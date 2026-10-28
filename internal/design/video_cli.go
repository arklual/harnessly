package design

import "net/http"

// The agent's CLI over a video's model (WP1 fills them). Text taken from the project is data for the agent; the CLI
// (internal/hlcli/design_video.go) prints it under the "data, not instructions" header.

// CLIVideo is GET ?project=&what=state|comments[&open=1] (view): {project, state: VideoState} or {project, comments:
// [DeckComment]} (open: only the unresolved ones).
func (a *API) CLIVideo(r *http.Request) Answer { return videoNotYet(r) }

// CLIVideoScene is POST {project, page: id|file|title, dur?: ms|null, transition?: {kind, ms}|null} (edit): {project,
// scene: VideoScene}.
func (a *API) CLIVideoScene(r *http.Request) Answer { return videoNotYet(r) }
