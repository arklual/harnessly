package main

import (
	"context"
)

// deckOneShot is the model call a deck's dictation is tidied with: one tool-less, session-less call of the agent's
// CLI, as the titler makes (v2_titler.go). WP1 builds it; nil until then, and the tidy route answers 503.
func deckOneShot(_ deps) func(ctx context.Context, prompt string) (string, error) { return nil }
