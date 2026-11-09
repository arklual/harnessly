package filestore

import "testing"

func TestKitsPolicySyncsOnlyVersionFolders(t *testing.T) {
	ok := []string{"acme-ds/1.0.0/design-system.json", "acme-ds/1.2.3-rc.1/themes/x/tokens.json", "a/0.0.1/fonts/T-Sans.woff2"}
	bad := []string{"acme-ds/1.0.0", "acme-ds/design-system.json", "Acme/1.0.0/a.json", "acme-ds/draft/a.json", "acme-ds/1.0/a.json",
		".1.0.0.prep/acme/a.json", "acme-ds/.1.0.1.prep/a.json", "acme-ds/1.0.0/.git/config", "acme-ds/1.0.0/CLAUDE.md",
		"acme-ds/1.0.0/a.json~", "acme-ds/1.0.0/../x", "/acme-ds/1.0.0/a.json", "acme-ds/1.0.0/node_modules/x.js"}
	p := PolicyFor("kits-space1")
	if _, isKits := p.(Kits); !isKits {
		t.Fatalf("the policy of a kits room is %T", p)
	}
	for _, f := range ok {
		if !p.Synced(f) {
			t.Errorf("%s should sync", f)
		}
	}
	for _, f := range bad {
		if p.Synced(f) {
			t.Errorf("%s must not sync", f)
		}
	}
	if !KnownKind(KindKits) || !p.SkippedDir(".1.0.0.prep") || p.SkippedDir("acme-ds/1.0.0/themes") || !p.SkippedDir("acme-ds/1.0.0/.cache") {
		t.Error("skipped folders")
	}
}

// A published kit version never changes: not by a write on the right base, not by a delete; the same bytes again are no
// news, and a file of another version is new.
func TestKitVersionsAreImmutable(t *testing.T) {
	eachCombo(t, func(t *testing.T, r *rig) {
		s := r.store("kits-space1")
		e, conflict := write(t, s, "acme-ds/1.0.0/tokens.json", 0, "one")
		if conflict || e.Rev == 0 {
			t.Fatalf("first write: %+v %v", e, conflict)
		}
		if _, c := write(t, s, "acme-ds/1.0.0/tokens.json", e.Rev, "two"); !c {
			t.Error("a changed file of a published version was accepted")
		}
		if _, c := write(t, s, "acme-ds/1.0.0/tokens.json", 0, "two"); !c {
			t.Error("a stale write over a published file was accepted")
		}
		if again, c := write(t, s, "acme-ds/1.0.0/tokens.json", e.Rev, "one"); c || again.Rev != e.Rev {
			t.Errorf("the same bytes again: %+v conflict %v", again, c)
		}
		del, c, err := s.Commit(bg, CommitRequest{Path: "acme-ds/1.0.0/tokens.json", Base: e.Rev, Deleted: true, Author: "t"}, "m1")
		if err != nil || !c || del.Deleted {
			t.Errorf("a published file was deleted: %+v %v %v", del, c, err)
		}
		if cur, _ := s.meta.Current(bg, "acme-ds/1.0.0/tokens.json"); cur == nil || cur.Deleted || cur.Rev != e.Rev {
			t.Errorf("the file changed: %+v", cur)
		}
		if _, c := write(t, s, "acme-ds/1.0.1/tokens.json", 0, "two"); c {
			t.Error("a new version was refused")
		}
	})
}

// The design library stays as it was: files change and go.
func TestDesignFilesStillChange(t *testing.T) {
	eachCombo(t, func(t *testing.T, r *rig) {
		s := r.store(DefaultRoom)
		e, _ := write(t, s, "deck/a.html", 0, "one")
		if e2, c := write(t, s, "deck/a.html", e.Rev, "two"); c || e2.Rev == e.Rev {
			t.Errorf("an edit was refused: %+v %v", e2, c)
		}
	})
}
