package api

import (
	"context"
	"testing"

	"github.com/ly-solutions/harnessly/internal/hub/store"
	"github.com/ly-solutions/harnessly/internal/hub/store/storetest"
)

type fakeHubBell struct {
	on   map[string]bool
	rung []string
}

func (f *fakeHubBell) Reads(_ context.Context, _, machineID string) bool { return f.on[machineID] }

func (f *fakeHubBell) Ring(_ context.Context, machineID, _, _, _, _, _ string) bool {
	f.rung = append(f.rung, machineID)
	return true
}

// A comment written over a teammate's machine rings the owner where the owner's window reads the hub's notices: the
// switch is asked for the owner's machine, not for the teammate's one the news came from.
func TestMachineNoticeAsksTheSwitchForThePersonsMachines(t *testing.T) {
	ctx := context.Background()
	db := storetest.Open(t)
	st := db.S()
	owner := store.User{Email: "owner@example.com", Name: "Owner"}
	mate := store.User{Email: "mate@example.com", Name: "Mate"}
	for _, u := range []*store.User{&owner, &mate} {
		if err := st.CreateUser(ctx, u); err != nil {
			t.Fatal(err)
		}
	}
	sp := &store.Space{Slug: "team", Name: "Team", CreatedBy: owner.ID}
	if err := st.CreateSpace(ctx, sp); err != nil {
		t.Fatal(err)
	}
	if err := st.AddMember(ctx, sp.ID, mate.ID, store.RoleMember); err != nil {
		t.Fatal(err)
	}
	mk := func(name, key string, by store.User) store.Machine {
		m := store.Machine{SpaceID: sp.ID, Name: name, Profile: "p", Via: "v", KeyPub: key, EncPub: key + "e", CreatedBy: by.ID}
		if err := st.CreateMachine(ctx, &m); err != nil {
			t.Fatal(err)
		}
		return m
	}
	ownerVM, ownerVM2, mateVM := mk("vm-owner", "k1", owner), mk("vm-owner-2", "k2", owner), mk("vm-mate", "k3", mate)

	bell := &fakeHubBell{on: map[string]bool{ownerVM.ID: true, ownerVM2.ID: true}}
	if !machineNotice(ctx, db, nil, "https://hub", "", bell, mateVM.ID, owner.Email, "comment:p:c1", "Новый комментарий к макету", "Mate: почему так", "https://hub/x") {
		t.Fatal("the owner's bell did not take the comment")
	}
	if len(bell.rung) != 1 || (bell.rung[0] != ownerVM.ID && bell.rung[0] != ownerVM2.ID) {
		t.Fatalf("rung %v, want once on one of the owner's machines", bell.rung)
	}
	// Off on every machine of the owner: nothing goes to the hub, even when it is on for the teammate's machine.
	bell = &fakeHubBell{on: map[string]bool{mateVM.ID: true}}
	machineNotice(ctx, db, nil, "https://hub", "", bell, mateVM.ID, owner.Email, "comment:p:c2", "t", "x", "l")
	if len(bell.rung) != 0 {
		t.Fatalf("rung %v on a machine the owner does not read the hub on", bell.rung)
	}
}
