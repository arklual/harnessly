package safego

import "testing"

func TestGoSurvivesAPanic(t *testing.T) {
	done := make(chan struct{})
	Go("test", func() {
		defer close(done)
		panic("boom")
	})
	<-done
}

func TestRunReturnsAfterAPanic(t *testing.T) {
	ran := false
	Run("test", func() {
		ran = true
		var m map[string]int
		m["x"] = 1
	})
	if !ran {
		t.Fatal("fn did not run")
	}
}
