package realtime

import (
	"strings"
	"testing"
)

func TestAssistantModeHasItsOwnPrompt(t *testing.T) {
	in := Instructions(ModeAssistant, "Чаты: «Лендинг» работает")
	for _, want := range []string{"assistant over their agent chats", "it reads", "searches the person's memory",
		"never «passed to an agent»", "naming the chat", "Be truthful about work", "Чаты: «Лендинг» работает"} {
		if !strings.Contains(in, want) {
			t.Errorf("assistant instructions miss %q", want)
		}
	}
	// Questions are the client's to answer, not the agents': the «everything goes to the agent» rule is not here.
	if strings.Contains(in, "ears and mouth") || strings.Contains(in, "The one rule above all") {
		t.Error("the assistant got another mode's rule")
	}
	if agent := Instructions(ModeAgent, ""); strings.Contains(agent, "assistant over their agent chats") {
		t.Error("the agent mode got the assistant's prompt")
	}
	if chat := Instructions(ModeChat, ""); strings.Contains(chat, "assistant over their agent chats") {
		t.Error("the chat mode got the assistant's prompt")
	}
}

func TestAssistantModeHandsOver(t *testing.T) {
	s := keySession("gpt-realtime", "marin", ModeAssistant, Instructions(ModeAssistant, ""))
	if s["tools"] == nil || !strings.Contains(s["instructions"].(string), "hand_over") {
		t.Fatal("no hand-over tool")
	}
}
