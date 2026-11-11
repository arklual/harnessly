package machines_test

import (
	"testing"

	"github.com/ly-solutions/harnessly/internal/hub/api"
	"github.com/ly-solutions/harnessly/internal/hub/hubtest"
)

// Every route under a space refuses a person of another space before it reads or changes anything, and the routes of
// the owners refuse a plain member as well; the space's own owner is let through.
func TestSpaceRoutesRefuseOtherSpaces(t *testing.T) {
	c := &cloud{}
	s := hubtest.New(t, hubtest.Env("HUB_PROVIDER_PROTOCOL", "v1"), hubtest.WithOptions(func(o *api.Options) { o.Provider = c }))
	s.SignIn("root@example.com") // the first account administers the installation; the others are plain people
	owner, mate, stranger := s.SignIn("owner@example.com"), s.SignIn("mate@example.com"), s.SignIn("stranger@example.com")
	spaceID, _ := owner.NewSpace("North")
	owner.Join(spaceID, mate)
	stranger.NewSpace("South")

	var made struct{ Op string }
	if r := owner.Do("POST", "/api/spaces/"+spaceID+"/machines/provision", map[string]any{"name": "box"}); r.Code != 202 {
		t.Fatalf("provision: %s", r)
	} else {
		r.JSON(&made)
	}
	base := "/api/spaces/" + spaceID + "/machines"
	type route struct {
		method, path string
		body         any
		ownersOnly   bool
	}
	routes := []route{
		{"GET", base, nil, false},
		{"POST", base + "/codes", map[string]any{"profile": "container"}, true},
		{"POST", base + "/local", map[string]any{}, true},
		{"POST", base + "/provision", map[string]any{"name": "box"}, true},
		{"GET", base + "/provision/" + made.Op, nil, true},
	}
	for _, rt := range routes {
		if r := stranger.Do(rt.method, rt.path, rt.body); r.Code != 403 {
			t.Errorf("another space %s %s: %s", rt.method, rt.path, r)
		}
		if !rt.ownersOnly {
			if r := mate.Do(rt.method, rt.path, rt.body); r.Code != 200 {
				t.Errorf("member %s %s: %s", rt.method, rt.path, r)
			}
			continue
		}
		if r := mate.Do(rt.method, rt.path, rt.body); r.Code != 403 {
			t.Errorf("member %s %s: %s", rt.method, rt.path, r)
		}
	}
	if c.made != 1 {
		t.Errorf("the provider made %d servers, want only the owner's one", c.made)
	}
	if r := owner.Do("GET", base+"/provision/"+made.Op, nil); r.Code != 200 {
		t.Errorf("owner reads the operation: %s", r)
	}
}
