package main

import (
	"crypto/sha256"
	"encoding/hex"
	"os"
	"path/filepath"
	"strings"

	"github.com/ly-solutions/harnessly/internal/agent"
	"github.com/ly-solutions/harnessly/internal/notifybots"
)

// withNotifyBots gives an agent that starts the workspace prompt with the Telegram bots' block after it, as the bots
// are at that moment: the text goes into a file of dir named by its hash. With no bot that has a chat it is the
// workspace's own file. Agents already running learn of a change with `harnessly notify list`.
func withNotifyBots(store *notifybots.Store, dir string, prompt func(string) string) func(string) string {
	return func(ws string) string {
		file := prompt(ws)
		bots, err := store.List()
		if err != nil {
			agent.Log("warn", "notify bots: not read for the prompt", agent.F{K: "err", V: err.Error()})
			return file
		}
		block := notifybots.PromptBlock(bots)
		if block == "" {
			return file
		}
		text := ""
		if raw, err := os.ReadFile(file); err == nil {
			text = strings.TrimSpace(strings.ToValidUTF8(string(raw), "�"))
		}
		if text != "" {
			text += "\n\n"
		}
		text += block
		sum := sha256.Sum256([]byte(text))
		target := filepath.Join(dir, "notify-"+hex.EncodeToString(sum[:])[:16]+".md")
		if have, err := os.ReadFile(target); err == nil && string(have) == text {
			return target
		}
		if err := os.MkdirAll(dir, 0o700); err == nil {
			err = os.WriteFile(target, []byte(text), 0o600)
			if err == nil {
				return target
			}
		}
		agent.Log("warn", "notify bots: the prompt file was not written", agent.F{K: "dir", V: dir})
		return file
	}
}
