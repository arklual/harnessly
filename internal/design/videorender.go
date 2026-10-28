package design

// A video's render (WP2b builds it): scenes to clips through ffmpeg, clips joined, subtitles burned in, published for
// guests; one job at a time through deckTurn(). WP1 reads the keys and the render state from here for VideoState.

// VideoSceneKey is the cache key of a scene's clip in f (sha256 of the board, deck-theme.css, the newest mtime of the
// project's other files, meta/scenes/<id>.json, the format, fps, draft, the engine's release and VideoRuntimeVersion).
func (l *Library) VideoSceneKey(id string, sc VideoScene, f VideoFormat, draft bool) (string, error) {
	return "", errVideoNotYet
}

// VideoRenders is the published state of each enabled format against the scenes' current keys.
func (l *Library) VideoRenders(id string, s VideoSettings, scenes []VideoScene) []VideoRenderInfo {
	out := []VideoRenderInfo{}
	for _, f := range s.Formats {
		out = append(out, VideoRenderInfo{Format: f})
	}
	return out
}

// StartVideoRender starts a render, or joins the running one asked the same (format, page, draft).
func (l *Library) StartVideoRender(id string, req VideoRenderRequest) (VideoRenderJob, error) {
	return VideoRenderJob{}, errVideoNotYet
}

// VideoRenderJobOf is the job id of the project; false when there is none.
func (l *Library) VideoRenderJobOf(id, job string) (VideoRenderJob, bool) {
	return VideoRenderJob{}, false
}

// VideoRunningJob is the project's queued or running render, nil when none.
func (l *Library) VideoRunningJob(id string) *VideoRenderJob { return nil }
