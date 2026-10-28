package main

import (
	"github.com/ly-solutions/harnessly/internal/design"
	"github.com/ly-solutions/harnessly/internal/locale"
	"github.com/ly-solutions/harnessly/internal/wire"
)

// What the first message of a new video tells the agent (WP5 writes the texts, TCK-3231).

// videoInit is the create screen's video as the library keeps it.
func videoInit(v *wire.DesignlyVideo) design.VideoInit {
	in := design.VideoInit{Seconds: v.Seconds, Subs: v.Subs}
	for _, f := range v.Formats {
		in.Formats = append(in.Formats, design.VideoFormat(f))
	}
	return in
}

// videoInitOf is the settings a create starts the video with: the page's, or the defaults.
func videoInitOf(c wire.DesignlyCreate) design.VideoInit {
	if c.Video != nil {
		return videoInit(c.Video)
	}
	d := design.DefaultVideoSettings()
	return design.VideoInit{Formats: d.Formats, Seconds: d.Seconds, Subs: d.Subs}
}

// videoKindLine is the kind line of a video: what a scene is and how it is built.
func videoKindLine() string {
	return locale.Pick("The project is a video: every board is one scene.", "Проект — видео: каждая доска — одна сцена.")
}

// videoLine is the line of the first message that tells the agent what the person asked of the video (v nil: the
// defaults) and how its scenes are timed with the CLI.
func videoLine(v *wire.DesignlyVideo, cli, project string) string {
	return locale.Pick("The settings are in meta/video.json (the runtime owns that file: do not edit it).",
		"Настройки лежат в meta/video.json (файл ведёт рантайм: не правь его).")
}
