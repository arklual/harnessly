package design

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
)

// A video's model (WP1 fills the rest: state, rev, settings, scene meta, comments). WP0 put here what a create and the
// project's kind need: telling a video, reading and writing its settings.

// IsVideo: the project is a video. Every video keeps meta/video.json from the moment it is made, beside the deck's
// meta/deck.json, so every runtime of a shared library tells a video the same way. A video is a deck too (IsDeck).
func (l *Library) IsVideo(id string) bool {
	return IsLibraryID(id) && isRealFile(l.deckFile(id, VideoSettingsFile))
}

// ValidateVideoSettings checks a video's settings against the contract's bounds.
func ValidateVideoSettings(s VideoSettings) error {
	if s.V != 1 {
		return deckErr(http400, "video.v must be 1", "video.v должен быть 1")
	}
	if len(s.Formats) == 0 || len(s.Formats) > len(VideoFormats) {
		return deckErr(http400, "formats: 16:9, 9:16 or both", "formats: 16:9, 9:16 или оба")
	}
	seen := map[VideoFormat]bool{}
	for _, f := range s.Formats {
		if !f.Valid() || seen[f] {
			return deckErr(http400, "formats: 16:9, 9:16 or both", "formats: 16:9, 9:16 или оба")
		}
		seen[f] = true
	}
	if s.FPS != VideoFPS {
		return deckErr(http400, fmt.Sprintf("fps must be %d", VideoFPS), fmt.Sprintf("fps должен быть %d", VideoFPS))
	}
	if s.Seconds != nil && (*s.Seconds < VideoSecondsMin || *s.Seconds > VideoSecondsMax) {
		return deckErr(http400, "seconds: from 15 to 300, or null for any", "seconds: от 15 до 300 или null, если не важно")
	}
	if s.Voice != VideoVoiceNone {
		return deckErr(http400, "voice must be none", "voice должен быть none")
	}
	return nil
}

// orderedFormats puts formats in the order of VideoFormats.
func orderedFormats(in []VideoFormat) []VideoFormat {
	out := []VideoFormat{}
	for _, f := range VideoFormats {
		for _, g := range in {
			if f == g {
				out = append(out, f)
				break
			}
		}
	}
	return out
}

// ReadVideoSettings is meta/video.json. A project without the file is not a video (404); a file that does not parse is
// an error: the settings are not guessed.
func (l *Library) ReadVideoSettings(id string) (VideoSettings, error) {
	raw, err := readFileLimited(l.deckFile(id, VideoSettingsFile), maxDeckFileBytes)
	if errors.Is(err, os.ErrNotExist) {
		return VideoSettings{}, deckErr(http404, "Not a video", "Это не видео")
	}
	if err != nil {
		return VideoSettings{}, err
	}
	s := DefaultVideoSettings()
	if err := json.Unmarshal(raw, &s); err != nil {
		return VideoSettings{}, fmt.Errorf("%s: %w", VideoSettingsFile, err)
	}
	return s, nil
}

// WriteVideoSettings validates and writes meta/video.json, the formats in their fixed order.
func (l *Library) WriteVideoSettings(id string, s VideoSettings) error {
	s.Formats = orderedFormats(s.Formats)
	if err := ValidateVideoSettings(s); err != nil {
		return err
	}
	if err := l.requireDeck(id); err != nil {
		return err
	}
	if err := l.ensureMetaDirs(id); err != nil {
		return err
	}
	_, err := writeIfChanged(l.deckFile(id, VideoSettingsFile), deckJSON(s))
	return err
}

// VideoInit is what a new video is made with (the create screen's settings). Formats empty: 16:9.
type VideoInit struct {
	Formats []VideoFormat
	Seconds *int
	Subs    bool
}

// BuildVideoSettings are the settings of a new video.
func BuildVideoSettings(in VideoInit) VideoSettings {
	s := DefaultVideoSettings()
	if len(in.Formats) > 0 {
		s.Formats = orderedFormats(in.Formats)
	}
	s.Seconds, s.Subs = in.Seconds, in.Subs
	return s
}

// InitVideo writes the settings of a new video. The deck's files come first (InitDeck): a video is a deck folder.
func (l *Library) InitVideo(id string, in VideoInit) error {
	return l.WriteVideoSettings(id, BuildVideoSettings(in))
}
