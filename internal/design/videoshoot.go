package design

import "context"

// The video's engine (WP2a builds it): a scene's board in a headless tab with video-runtime.js, seeked to a time and
// captured as a JPEG. The render (videorender.go) and the frame route call it through videoFramesImpl.

// videoFrames opens the scene's board in tab at f's size (half of it for a draft) and seeks it to each of times (ms
// from the scene's start), calling each in order with the frame; Same is set when nothing changed since the previous
// frame. It stops at the first error each returns.
func (l *Library) videoFrames(ctx context.Context, tab *deckTab, artifact string, sc VideoScene, f VideoFormat, draft bool,
	times []int64, each func(videoShot) error) error {
	return errVideoNotYet
}
