package convo

import (
	"context"
	"os"
	"path/filepath"
	"testing"

	"github.com/ly-solutions/harnessly/internal/wire"
)

// A folder made a project goes out as project_upsert at the seq the answer names, is in the next convs snapshot with
// the default folder, and the same folder again is the same project.
func TestAFolderMadeAProjectIsPublishedAndListed(t *testing.T) {
	r := newRig(t)
	folder := filepath.Join(r.dir, "work")
	if err := os.MkdirAll(filepath.Join(folder, ".git"), 0o755); err != nil {
		t.Fatal(err)
	}
	res := r.do(wire.ProjectCreateCmd{OpID: "p1", Path: folder})
	if res.R != wire.ResultAccepted || res.ID == nil || res.Ch != wire.ChannelConvs {
		t.Fatalf("project.create: %+v", res)
	}
	evs := r.events(wire.EvProjectUpsert)
	if len(evs) != 1 || evs[0].seq != res.Seq {
		t.Fatalf("events %+v, answer at %d", evs, res.Seq)
	}
	got := evs[0].e.(wire.ProjectUpsertEv).Project
	if got.ID != *res.ID || got.Path != folder || got.Name != "work" || !got.Git || got.MachineID != "m1" {
		t.Fatalf("project: %+v", got)
	}
	again := r.do(wire.ProjectCreateCmd{OpID: "p2", Path: folder + "/"})
	if again.ID == nil || *again.ID != *res.ID || len(r.events(wire.EvProjectUpsert)) != 2 {
		t.Fatalf("the same folder again: %+v", again)
	}
	snap, err := r.rt.Conversations(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if len(snap.Projects) != 1 || snap.Projects[0] != got {
		t.Fatalf("snapshot projects: %+v", snap.Projects)
	}
	if err := snap.Validate(); err != nil {
		t.Fatal(err)
	}
}

func TestAFileOrAnAbsentFolderIsNotAProject(t *testing.T) {
	r := newRig(t)
	file := filepath.Join(r.dir, "f")
	if err := os.WriteFile(file, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	for _, path := range []string{file, filepath.Join(r.dir, "absent")} {
		if res := r.do(wire.ProjectCreateCmd{OpID: "p" + path, Path: path}); res.R != wire.ResultRefused || res.Code != wire.RefuseNotFound {
			t.Fatalf("%s: %+v", path, res)
		}
	}
	if snap, _ := r.rt.Conversations(context.Background()); len(snap.Projects) != 0 {
		t.Fatalf("projects: %+v", snap.Projects)
	}
}

// A project outlives the runtime, and a conversation made in it starts in its folder.
func TestAProjectIsKeptAndAConversationStartsInIt(t *testing.T) {
	r := newRig(t)
	folder := filepath.Join(r.dir, "kept")
	if err := os.MkdirAll(folder, 0o755); err != nil {
		t.Fatal(err)
	}
	res := r.do(wire.ProjectCreateCmd{OpID: "p1", Path: folder})
	if res.ID == nil {
		t.Fatalf("project.create: %+v", res)
	}
	r.rt = r.runtime()
	if err := r.rt.Start(context.Background()); err != nil {
		t.Fatal(err)
	}
	snap, _ := r.rt.Conversations(context.Background())
	if len(snap.Projects) != 1 || snap.Projects[0].ID != *res.ID {
		t.Fatalf("after the restart: %+v", snap.Projects)
	}
	made := r.do(wire.ConversationCreateCmd{OpID: "c1", ProjectID: *res.ID, Provider: wire.ProviderClaude})
	if made.R != wire.ResultAccepted || made.ID == nil {
		t.Fatalf("create: %+v", made)
	}
	if len(r.launcher.launched) != 1 || r.launcher.launched[0].Cwd != folder {
		t.Fatalf("launched: %+v", r.launcher.launched)
	}
}

// A project is called what the person named it, else by its folder; the same folder again keeps its first name.
func TestAProjectIsCalledWhatThePersonNamedIt(t *testing.T) {
	r := newRig(t)
	named, plain := filepath.Join(r.dir, "app-1"), filepath.Join(r.dir, "app-2")
	for _, d := range []string{named, plain} {
		if err := os.MkdirAll(d, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	r.do(wire.ProjectCreateCmd{OpID: "p1", Path: named, Name: "  Платформа  "})
	r.do(wire.ProjectCreateCmd{OpID: "p2", Path: plain})
	r.do(wire.ProjectCreateCmd{OpID: "p3", Path: named, Name: "Другое"})
	snap, _ := r.rt.Conversations(context.Background())
	if len(snap.Projects) != 2 || snap.Projects[0].Name != "Платформа" || snap.Projects[1].Name != "app-2" {
		t.Fatalf("projects: %+v", snap.Projects)
	}
}
