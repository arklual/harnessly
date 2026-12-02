package proxy_test

import (
	"testing"

	"github.com/ly-solutions/harnessly/internal/hub/hubtest"
)

// A comment's notice links the design on the machine it was saved on; a person who may not open that machine is sent
// to the same design on a machine they may open, with the thread kept.
func TestDesignLinkOfAClosedMachineOpensOnTheirOwn(t *testing.T) {
	f := setup(t, orgsOn, hubtest.Env("HUB_ACCESS_ENFORCE", "on"))
	listed, other := f.s.SignIn("listed@example.com"), f.s.SignIn("other@example.com")
	f.owner.Join(f.spaceID, listed)
	f.owner.Join(f.spaceID, other)
	f.share(t, listed.ID)
	mine := f.owner.Machine(f.spaceID, f.runtime()) // open to the whole space
	if r := other.Do("GET", "/m/"+mine.MachineID+"/headers", nil); r.Code != 200 {
		t.Fatalf("own machine: %s", r)
	}

	r := other.Do("GET", "/m/"+f.id+"/designly/p1?comment=c1", nil, "Accept", "text/html")
	if r.Code != 302 || r.Header.Get("Location") != "/m/"+mine.MachineID+"/designly/p1?comment=c1" {
		t.Fatalf("closed machine: %s %q", r, r.Header.Get("Location"))
	}
	// Anything else of the closed machine stays closed, and its own people are not sent away.
	if r := other.Do("GET", "/m/"+f.id+"/", nil, "Accept", "text/html"); r.Code != 403 {
		t.Errorf("page: %s", r)
	}
	if r := listed.Do("GET", "/m/"+f.id+"/designly/p1", nil, "Accept", "text/html"); r.Code != 200 {
		t.Errorf("listed: %s", r)
	}
}
