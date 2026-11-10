package main

import "testing"

// The conversations own the chats' sessions unless the variable says 0.
func TestSessionOwnerSwitch(t *testing.T) {
	for value, want := range map[string]bool{"": true, "1": true, "on": true, "0": false} {
		if got := sessionOwnerOn(func(string) string { return value }); got != want {
			t.Errorf("%s=%q: owner on %v, want %v", sessionOwnerEnv, value, got, want)
		}
	}
	// With no v2 running nothing is a chat's.
	if (&core{}).chatOwns("hs-ws-a-pane-1-tab-x") {
		t.Errorf("a core without v2 owns a session")
	}
}
