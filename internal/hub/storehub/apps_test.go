package storehub

import "testing"

// HRN-898: in the apps collection a machine sees its own person's user areas and nobody else's; the space's, chats'
// and documents' areas are the whole space's.
func TestAppsCollectionKeepsUserAreasToTheirPerson(t *testing.T) {
	me, other := PersonName("user-1"), PersonName("user-2")
	if me == "" || me == other || PersonName("") != "" || me != PersonName("user-1") {
		t.Fatalf("names: %q %q", me, other)
	}
	sees := appsSees(me)
	for p, want := range map[string]bool{
		"storage/acme.board/user/" + me + ".json":    true,
		"storage/acme.board/user/" + other + ".json": false,
		"storage/acme.board/space/area.json":         true,
		"storage/acme.board/doc/guest-1.json":        true,
		"bundles/acme.board/manifest.json":           true,
	} {
		if got := sees(p); got != want {
			t.Errorf("sees(%s) = %v, want %v", p, got, want)
		}
	}
	if appsSees("")("storage/acme.board/user/" + me + ".json") {
		t.Error("a machine nobody made sees a person's user area")
	}
}
