package preview

import "testing"

func TestResolveListedOpensOnlyPrivateNetworks(t *testing.T) {
	lookup := func(answers ...string) Lookup {
		return func(string) ([]string, error) { return answers, nil }
	}
	self := map[string]bool{"100.64.0.9": true}
	for name, c := range map[string]struct {
		answers []string
		want    string
	}{
		"overlay":    {[]string{"100.64.3.7"}, ""},
		"office":     {[]string{"10.1.2.3", "192.168.1.5"}, ""},
		"public":     {[]string{"203.0.113.10"}, "forbidden"}, // a documentation range stays special
		"loopback":   {[]string{"100.64.3.7", "127.0.0.1"}, "forbidden"},
		"link-local": {[]string{"169.254.169.254"}, "forbidden"},
		"own":        {[]string{"100.64.0.9"}, "forbidden"},
		"ula":        {[]string{"fd00::1"}, ""},
		"v6 local":   {[]string{"fe80::1"}, "forbidden"},
	} {
		got := ResolveListed("gitlab.example.ru", lookup(c.answers...), self)
		if got.Error != c.want {
			t.Errorf("%s: %+v, want %q", name, got, c.want)
		}
	}
	if got := ResolveListed("gitlab.example.ru", lookup("8.8.8.8"), self); got.Error != "" || got.Address != "8.8.8.8" {
		t.Errorf("a public answer: %+v", got)
	}
	if got := ResolvePublic("gitlab.example.ru", lookup("100.64.3.7"), self); got.Error != "forbidden" {
		t.Errorf("an unlisted host into the overlay: %+v", got)
	}
}

func TestPrivateHostsTakesNamesOnly(t *testing.T) {
	got := PrivateHosts([]string{" GitLab.Example.RU. ", "10.0.0.1", "localhost", "a.localhost", "x.ru:443", "", "u@x.ru"})
	if len(got) != 1 || !got["gitlab.example.ru"] {
		t.Fatalf("got %v", got)
	}
}
