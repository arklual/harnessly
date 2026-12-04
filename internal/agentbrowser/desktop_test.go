package agentbrowser

import (
	"errors"
	"testing"
)

func TestRetiredDesktopProfile(t *testing.T) {
	dir := t.TempDir()
	store := OpenProfiles(dir, "")
	const id = "desktop-mac1"
	saved := Profile{ID: id, Name: "Browser on Mac", Kind: "attached", CDP: "desktop:mac1"}
	if err := store.change(func(data *profileData) error {
		data.Profiles[id] = saved
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	store = OpenProfiles(dir, "")
	profile, ok := store.Lookup(id)
	if !ok {
		t.Fatal("previously saved profile is missing")
	}
	if status := attachedStatus(profile); status.State != "error" || status.Error != errRetiredDesktop.Error() {
		t.Fatalf("retired profile status: %+v", status)
	}
	if conn, err := dialAttached(t.Context(), profile.CDP, nil); conn != nil || !errors.Is(err, errRetiredDesktop) {
		t.Fatalf("retired profile dial: %v, %v", conn, err)
	}
}
