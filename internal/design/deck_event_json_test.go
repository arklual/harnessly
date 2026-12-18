package design

import (
	"encoding/json"
	"testing"
)

func TestDeckEventTakesFractionalMilliseconds(t *testing.T) {
	var req struct {
		Lines []DeckEvent `json:"lines"`
	}
	body := `{"lines":[{"k":"slide","page":"01M958S5SJ9R0D2CKAHADHZ3J4","i":0,"t":1.2999999523162842},` +
		`{"k":"asr","t0":1500.4,"text":"hello","t":2310.6000000238419},{"k":"step","n":2,"t":3000},` +
		`{"k":"cursor","x":12,"y":40.5,"t":3100.5}]}`
	if err := json.Unmarshal([]byte(body), &req); err != nil {
		t.Fatalf("a batch with fractional times is refused: %v", err)
	}
	if len(req.Lines) != 4 {
		t.Fatalf("lines = %d", len(req.Lines))
	}
	if e := req.Lines[0]; e.T != 1 || e.K != "slide" || e.I == nil || *e.I != 0 || e.Page == "" {
		t.Fatalf("slide = %+v", e)
	}
	if e := req.Lines[1]; e.T != 2311 || e.T0 == nil || *e.T0 != 1500 || e.Text != "hello" {
		t.Fatalf("asr = %+v", e)
	}
	if e := req.Lines[2]; e.T != 3000 || e.N == nil || *e.N != 2 {
		t.Fatalf("step = %+v", e)
	}
	if e := req.Lines[3]; e.T != 3101 || e.X == nil || *e.Y != 40.5 {
		t.Fatalf("cursor = %+v", e)
	}
	out, err := json.Marshal(req.Lines[0])
	if err != nil || string(out) != `{"t":1,"k":"slide","page":"01M958S5SJ9R0D2CKAHADHZ3J4","i":0}` {
		t.Fatalf("written back as %s (%v)", out, err)
	}
}

func TestDeckEventStillRefusesNonsense(t *testing.T) {
	var e DeckEvent
	if err := json.Unmarshal([]byte(`{"k":"slide","t":"soon"}`), &e); err == nil {
		t.Fatal("a time that is not a number is taken")
	}
}
