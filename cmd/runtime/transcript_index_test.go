package main

import "testing"

// The readers share one read unless the variable is exactly 0: that is the way back to a cursor each without a
// release.
func TestTranscriptIndexSwitch(t *testing.T) {
	for value, want := range map[string]bool{"": true, "1": true, "on": true, "0": false} {
		if got := transcriptIndexOn(func(string) string { return value }); got != want {
			t.Errorf("%s=%q: on=%v", transcriptIndexEnv, value, got)
		}
	}
}
