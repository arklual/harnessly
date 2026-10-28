package design

import "net/http"

// The routes of a video's frames, check and render. Two packages fill this file, each only inside its own section.

// ==== WP2a: frames and check ====

// VideoFrame is GET ?artifact&page&at&format[&draft] (view, body route): the scene's frame at `at` ms as image/jpeg.
func (a *API) VideoFrame(w http.ResponseWriter, r *http.Request) { videoNotYetBody(w, r) }

// CLIVideoFrame is GET ?project&page&at[&format&strip=a:b:step&draft] (view): {frames: [{t, path}]}, absolute paths of
// the cached JPEGs for the agent to open.
func (a *API) CLIVideoFrame(r *http.Request) Answer { return videoNotYet(r) }

// CLIVideoCheck is POST {project, page?, format?} (view): {issues: [VideoCheckIssue]}.
func (a *API) CLIVideoCheck(r *http.Request) Answer { return videoNotYet(r) }

// ==== end WP2a ====

// ==== WP2b: render and file ====

// VideoRender is POST {artifact, format, page?, draft} (edit): the VideoRenderJob; and GET ?artifact&id (view): the job.
func (a *API) VideoRender(r *http.Request) Answer { return videoNotYet(r) }

// VideoFile is GET ?artifact&format (view, body route): the published MP4 of the format, as an attachment.
func (a *API) VideoFile(w http.ResponseWriter, r *http.Request) { videoNotYetBody(w, r) }

// CLIVideoRender is POST {project, format, page?, draft} (edit) and GET ?project&id (view): as VideoRender.
func (a *API) CLIVideoRender(r *http.Request) Answer { return videoNotYet(r) }

// ==== end WP2b ====
