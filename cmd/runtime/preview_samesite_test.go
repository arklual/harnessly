package main

import "testing"

func TestSameSiteOrigins(t *testing.T) {
	cases := []struct {
		a, b string
		want bool
	}{
		{"https://ai-sergey-1.preview.ticksly.ru", "https://ai.ticksly.ru", true},
		{"https://slot.preview.example.com", "https://hub.example.com", true},
		{"https://slot.preview.other.org", "https://ai.ticksly.ru", false},
		{"http://ai-sergey-1.preview.ticksly.ru", "https://ai.ticksly.ru", false},
		{"https://a.github.io", "https://b.github.io", false},
		{"", "https://ai.ticksly.ru", false},
	}
	for _, c := range cases {
		if got := sameSiteOrigins(c.a, c.b); got != c.want {
			t.Errorf("sameSiteOrigins(%q, %q) = %v, want %v", c.a, c.b, got, c.want)
		}
	}
}
