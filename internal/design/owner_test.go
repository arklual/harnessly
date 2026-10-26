package design

import (
	"os"
	"path/filepath"
	"testing"
)

func ownerLibrary(t *testing.T, root, user, email string) *Library {
	t.Helper()
	l := New(Config{LibraryDir: root, DataDir: t.TempDir(), OwnerEmail: email,
		Texts: Texts{People: map[string]string{"p.smirnov": "Пётр", "o.orlov": "Олег"}}})
	l.osUser = func() string { return user }
	// A route may start the history; it must stop before the temporary folders go.
	t.Cleanup(l.StopBackground)
	return l
}

// A project made by a runtime remembers its person; another runtime of the library reads it and is not the owner.
func TestOwnerIsRecordedAndReadByOtherRuntimes(t *testing.T) {
	root := t.TempDir()
	if err := os.MkdirAll(filepath.Join(root, "site", ProjectDirname), 0o777); err != nil {
		t.Fatal(err)
	}
	mine := ownerLibrary(t, root, "se", "p.smirnov@example.com")
	other := ownerLibrary(t, root, "ki", "o.orlov@example.com")

	if _, ok := mine.ReadOwner("site"); ok {
		t.Fatal("an owner before anyone made it")
	}
	if err := mine.SetOwner("site"); err != nil {
		t.Fatal(err)
	}
	// A second record never replaces the first.
	if err := other.SetOwner("site"); err != nil {
		t.Fatal(err)
	}
	owner, ok := other.ReadOwner("site")
	if !ok || owner.Name != "Пётр" || owner.User != "se" {
		t.Fatalf("owner = %+v, %v", owner, ok)
	}
	idMine, _ := mine.Identity()
	idOther, _ := other.Identity()
	if !owner.Mine(idMine) || owner.Mine(idOther) {
		t.Fatal("whose it is")
	}
	if (Owner{}).Mine(Identity{}) {
		t.Fatal("nobody owns what has no owner")
	}
}

// What the shared folder holds is untrusted: a link, a blank or a wrong-typed field is no owner.
func TestOwnerFileIsReadWithDistrust(t *testing.T) {
	root := t.TempDir()
	l := ownerLibrary(t, root, "se", "p.smirnov@example.com")
	write := func(id, body string) {
		writeFile(t, filepath.Join(root, id, OwnerFile), body)
	}
	write("blank", `{"v":1,"user":"se","name":"  "}`)
	write("typed", `{"v":1,"user":7,"name":"Пётр"}`)
	write("broken", `{"user":`)
	writeFile(t, filepath.Join(root, "outside.json"), `{"user":"x","name":"Чужой"}`)
	if err := os.MkdirAll(filepath.Join(root, "linked"), 0o777); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(filepath.Join(root, "outside.json"), filepath.Join(root, "linked", OwnerFile)); err != nil {
		t.Fatal(err)
	}
	for _, id := range []string{"blank", "typed", "broken", "linked", "missing", "../escape"} {
		if o, ok := l.ReadOwner(id); ok {
			t.Fatalf("%s: owner %+v", id, o)
		}
	}
	if err := l.SetOwner("../escape"); err != nil {
		t.Fatal(err)
	}
}

// The owner is a person, not a Unix user (TCK-3195): the same person under another Unix user on another machine
// owns the project; another person under the same Unix user (self-hosted machines all run as one) does not; a file
// without a person keeps comparing the Unix user.
func TestOwnerIsMatchedByPersonOverUnixUser(t *testing.T) {
	root := t.TempDir()
	if err := os.MkdirAll(filepath.Join(root, "site", ProjectDirname), 0o777); err != nil {
		t.Fatal(err)
	}
	maker := ownerLibrary(t, root, "se", "p.smirnov@example.com")
	if err := maker.SetOwner("site"); err != nil {
		t.Fatal(err)
	}
	owner, ok := maker.ReadOwner("site")
	if !ok || owner.Person != "p.smirnov@example.com" {
		t.Fatalf("owner = %+v, %v", owner, ok)
	}
	samePersonOtherUser, _ := ownerLibrary(t, root, "coder", "P.Smirnov@example.com").Identity()
	otherPersonSameUser, _ := ownerLibrary(t, root, "se", "o.orlov@example.com").Identity()
	sameLocalOtherDomain, _ := ownerLibrary(t, root, "se", "p.smirnov@other.org").Identity()
	noAddressSameUser, _ := ownerLibrary(t, root, "se", "").Identity()
	if !owner.Mine(samePersonOtherUser) {
		t.Fatal("the same person under another Unix user is the owner")
	}
	if owner.Mine(otherPersonSameUser) || owner.Mine(sameLocalOtherDomain) || owner.Mine(noAddressSameUser) {
		t.Fatal("another person under the same Unix user is not the owner")
	}

	legacy := Owner{User: "se", Name: "Пётр", V: 2, Private: true}
	if !legacy.Mine(Identity{Runtime: "se"}) || legacy.Mine(samePersonOtherUser) {
		t.Fatal("a file without a person compares the Unix user")
	}

	// A runtime that knows no address records no person, like before.
	if err := os.MkdirAll(filepath.Join(root, "bare", ProjectDirname), 0o777); err != nil {
		t.Fatal(err)
	}
	if err := ownerLibrary(t, root, "se", "").SetOwner("bare"); err != nil {
		t.Fatal(err)
	}
	if o, ok := ownerLibrary(t, root, "se", "").ReadOwner("bare"); !ok || o.Person != "" {
		t.Fatalf("bare owner = %+v, %v", o, ok)
	}
}

// An owner file made before TCK-3195 gets its person from the runtime that made it, once that runtime knows its
// address; the file of another Unix user, or a runtime without an address, leaves it alone.
func TestOwnerFileIsBackfilledWithPerson(t *testing.T) {
	root := t.TempDir()
	body := `{"v":2,"user":"se","name":"Пётр","private":true}`
	for _, id := range []string{"mine", "theirs", "bare"} {
		writeFile(t, filepath.Join(root, id, OwnerFile), body)
	}
	other := ownerLibrary(t, root, "ki", "o.orlov@example.com")
	if o, ok := other.ReadOwner("theirs"); !ok || o.Person != "" {
		t.Fatalf("another user's file: %+v, %v", o, ok)
	}
	if b, _ := os.ReadFile(filepath.Join(root, "theirs", OwnerFile)); string(b) != body {
		t.Fatalf("another user's file changed: %s", b)
	}
	noMail := ownerLibrary(t, root, "se", "")
	if o, _ := noMail.ReadOwner("bare"); o.Person != "" {
		t.Fatal("no address, no person")
	}
	if b, _ := os.ReadFile(filepath.Join(root, "bare", OwnerFile)); string(b) != body {
		t.Fatalf("file changed without an address: %s", b)
	}
	me := ownerLibrary(t, root, "se", "P.Smirnov@example.com")
	o, ok := me.ReadOwner("mine")
	if !ok || o.Person != "p.smirnov@example.com" || o.User != "se" || o.Name != "Пётр" || !o.Private || o.V != 2 {
		t.Fatalf("backfilled: %+v, %v", o, ok)
	}
	if again, _ := other.ReadOwner("mine"); again.Person != "p.smirnov@example.com" {
		t.Fatalf("read back: %+v", again)
	}
}
