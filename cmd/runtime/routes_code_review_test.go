package main

import (
	"testing"

	"github.com/ly-solutions/harnessly/internal/connections"
)

// A review is written only through a connection the person made: the deployment's GitLab reads, never writes.
func TestReviewConnPrefersThePersonsOwnAndNeverWritesWithTheDeployments(t *testing.T) {
	env := connections.Conn{ID: "env-gitlab", Kind: connections.GitLab, BaseURL: "https://gl.example", Env: true}
	own := connections.Conn{ID: "c1", Kind: connections.GitLab, BaseURL: "https://GL.example/"}
	primary := connections.Conn{ID: "c2", Kind: connections.GitLab, BaseURL: "https://gl.example", Primary: true}
	other := connections.Conn{ID: "c3", Kind: connections.GitLab, BaseURL: "https://other.example"}
	tracker := connections.Conn{ID: "c4", Kind: connections.YouTrack, BaseURL: "https://gl.example"}

	if c, personal, ok := pickReviewConn([]connections.Conn{env, tracker, other}, "gl.example"); !ok || personal || c.ID != "env-gitlab" {
		t.Errorf("only the deployment's: %s %v %v", c.ID, personal, ok)
	}
	if c, personal, ok := pickReviewConn([]connections.Conn{env, own}, "gl.example"); !ok || !personal || c.ID != "c1" {
		t.Errorf("own over the deployment's: %s %v %v", c.ID, personal, ok)
	}
	if c, _, _ := pickReviewConn([]connections.Conn{own, env, primary}, "gl.example"); c.ID != "c2" {
		t.Errorf("the primary of the own: %s", c.ID)
	}
	if _, _, ok := pickReviewConn([]connections.Conn{tracker, other}, "gl.example"); ok {
		t.Error("a host without a GitLab connection")
	}
}
