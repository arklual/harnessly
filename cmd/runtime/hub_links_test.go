package main

import (
	"os"
	"path/filepath"
	"testing"
)

func TestHubLinksOverlayTheMachinesEnvironment(t *testing.T) {
	t.Setenv("RUNTIME_STAND_DOMAIN", "own.example.com")
	t.Setenv("RUNTIME_GITLAB_HOSTS", "gitlab.own.example.com")
	t.Setenv("RUNTIME_TRACKER_ISSUE_URL", "https://own-tracker.example.com/i/{key}")
	dir := t.TempDir()
	h := newHubLinks([]string{dir})
	write := func(body string) {
		t.Helper()
		if err := os.WriteFile(filepath.Join(dir, "environment.json"), []byte(body), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	write(`{"rev":1,"links":{"standDomain":"*.preview.example.org","trackerUrl":"https://tracker.example.org/"}}`)
	if !h.apply() {
		t.Fatal("first links: nothing applied")
	}
	for name, want := range map[string]string{
		"RUNTIME_STAND_DOMAIN":      "preview.example.org",
		"RUNTIME_TRACKER_URL":       "https://tracker.example.org",
		"RUNTIME_TRACKER_HOSTS":     "tracker.example.org",
		"RUNTIME_TRACKER_ISSUE_URL": "",
		"RUNTIME_GITLAB_HOSTS":      "gitlab.own.example.com",
	} {
		if got := os.Getenv(name); got != want {
			t.Errorf("%s = %q, want %q", name, got, want)
		}
	}
	if h.apply() {
		t.Error("the same links applied twice")
	}
	// The organization clears them: the machine's own values come back.
	write(`{"rev":2}`)
	h.apply()
	if os.Getenv("RUNTIME_STAND_DOMAIN") != "own.example.com" || os.Getenv("RUNTIME_TRACKER_ISSUE_URL") != "https://own-tracker.example.com/i/{key}" {
		t.Errorf("own values not back: %q %q", os.Getenv("RUNTIME_STAND_DOMAIN"), os.Getenv("RUNTIME_TRACKER_ISSUE_URL"))
	}
	if _, set := os.LookupEnv("RUNTIME_TRACKER_URL"); set {
		t.Error("a variable the machine never had stays set")
	}
}
