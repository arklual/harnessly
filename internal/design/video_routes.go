package design

import "net/http"

// A video's model routes (WP1 fills them): the state, the settings, a scene's duration and transition, and comments on
// a moment or a stretch. Each answers 501 until its part is built.

// Video is GET ?artifact= (view): the VideoState.
func (a *API) Video(r *http.Request) Answer { return videoNotYet(r) }

// VideoSettings is PUT {artifact, settings: {formats?, subs?, seconds?}} (edit): {settings: VideoSettings}.
func (a *API) VideoSettings(r *http.Request) Answer { return videoNotYet(r) }

// VideoScene is PUT {artifact, page, dur: ms|null, transition: {kind, ms}|null} (edit): {scene: VideoScene}.
func (a *API) VideoScene(r *http.Request) Answer { return videoNotYet(r) }

// VideoComments is POST {artifact, page, t0, t1|null, format, x|null, y|null, block, label, text} (comment): the
// DeckComment with view "video"; and PATCH as DeckComments' (comment).
func (a *API) VideoComments(r *http.Request) Answer { return videoNotYet(r) }
