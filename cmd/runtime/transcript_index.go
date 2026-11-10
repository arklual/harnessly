package main

import (
	"os"

	"github.com/ly-solutions/harnessly/internal/agent"
	"github.com/ly-solutions/harnessly/internal/transcriptindex"
)

// transcriptIndexEnv set to 0 keeps every reader of a transcript reading the file with a cursor of its own, as
// before the readers shared one read; anything else, or nothing, shares it.
const transcriptIndexEnv = "RUNTIME_TRANSCRIPT_INDEX"

func transcriptIndexOn(getenv func(string) string) bool { return getenv(transcriptIndexEnv) != "0" }

// newTranscriptIndex is the runtime's one reader of what transcripts gain; nil when switched off, which every reader
// takes for reading by itself.
func newTranscriptIndex() *transcriptindex.Index {
	if !transcriptIndexOn(os.Getenv) {
		agent.Log("info", "transcripts: every reader reads the file itself ("+transcriptIndexEnv+"=0)")
		return nil
	}
	return transcriptindex.New(transcriptindex.Options{Warn: func(msg string, kv ...any) {
		fs := make([]agent.F, 0, len(kv)/2)
		for i := 0; i+1 < len(kv); i += 2 {
			if k, ok := kv[i].(string); ok {
				fs = append(fs, agent.F{K: k, V: kv[i+1]})
			}
		}
		agent.Log("warn", msg, fs...)
	}})
}
