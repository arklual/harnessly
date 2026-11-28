package mcpconn

import "testing"

// A tool whose name has no word in it ("-", "_", "") is judged, not a panic (HRN-1831).
func TestClassifyNameWithoutWords(t *testing.T) {
	for _, name := range []string{"-", "_", "", "list"} {
		c := Classify([]ToolSpec{{Name: name}})
		if len(c) != 1 || c[0].Tool != name {
			t.Fatalf("%q: %+v", name, c)
		}
	}
}
