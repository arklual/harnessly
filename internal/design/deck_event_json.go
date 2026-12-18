package design

import (
	"encoding/json"
	"math"
)

// UnmarshalJSON reads a recording's event as the page sends it. The page stamps an event with performance.now()
// differences, which carry a fraction of a millisecond in Chrome (Firefox rounds its clock to whole milliseconds), so
// t, t0, i and n may come as 1234.5: they are rounded to the nearest whole number instead of refusing the whole batch,
// which the page would then send again and again and the recording would lose every slide change.
func (e *DeckEvent) UnmarshalJSON(b []byte) error {
	var raw struct {
		T    float64  `json:"t"`
		K    string   `json:"k"`
		Page string   `json:"page"`
		I    *float64 `json:"i"`
		N    *float64 `json:"n"`
		X    *float64 `json:"x"`
		Y    *float64 `json:"y"`
		R    *float64 `json:"r"`
		On   *bool    `json:"on"`
		T0   *float64 `json:"t0"`
		Text string   `json:"text"`
	}
	if err := json.Unmarshal(b, &raw); err != nil {
		return err
	}
	*e = DeckEvent{T: roundMs(raw.T), K: raw.K, Page: raw.Page, X: raw.X, Y: raw.Y, R: raw.R, On: raw.On, Text: raw.Text}
	if raw.I != nil {
		i := int(roundMs(*raw.I))
		e.I = &i
	}
	if raw.N != nil {
		n := int(roundMs(*raw.N))
		e.N = &n
	}
	if raw.T0 != nil {
		t0 := roundMs(*raw.T0)
		e.T0 = &t0
	}
	return nil
}

// roundMs is a number of the page as a whole number; what is not a finite number is 0.
func roundMs(v float64) int64 {
	if math.IsNaN(v) || math.IsInf(v, 0) || math.Abs(v) > 1<<53 {
		return 0
	}
	return int64(math.Round(v))
}
