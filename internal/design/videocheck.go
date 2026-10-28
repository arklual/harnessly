package design

import "context"

// A video's check (WP2a builds it): the static lint of the boards' scripts, moments past a scene's end, and in Chrome at
// each scene's end per enabled format text overflow, blocks off screen, small text in 9:16 and frames that are not
// deterministic.

// VideoCheck checks the scene page (nil: every scene) in format f (nil: every enabled format).
func (l *Library) VideoCheck(ctx context.Context, id string, page *string, f *VideoFormat) ([]VideoCheckIssue, error) {
	return nil, errVideoNotYet
}
