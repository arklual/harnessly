package proxy_test

import (
	"strconv"
	"testing"

	"github.com/ly-solutions/harnessly/internal/hub/hubtest"
	"github.com/ly-solutions/harnessly/internal/hub/proxy"
	"github.com/ly-solutions/harnessly/internal/hub/store"
)

func TestProviderAccountsAcrossMachines(t *testing.T) {
	s := hubtest.New(t, fleetOn, withWorkspace)
	alice := s.SignIn("alice@example.com")
	bob := s.SignIn("bob@example.com")
	spaceA, _ := alice.NewSpace("Alice")
	spaceB, _ := bob.NewSpace("Bob")
	m1 := alice.Machine(spaceA, nil)
	m2 := bob.Machine(spaceB, nil)

	now := s.Clock.Now()
	future := now.Unix() + 7200
	agentsJSON := `[{"provider":"claude","status":"ready","models":[]},{"provider":"codex","status":"ready","models":[]}]`
	usageJSON := `{"claude":{"plan":"max","sevenDay":{"usedPct":16,"resetsAt":` + strconv.FormatInt(future, 10) + `}}}`
	if _, err := s.DB.Exec(t.Context(), `INSERT INTO machine_cards (machine_id, agents, usage, usage_at) VALUES (?, ?, ?, ?)`,
		m1.MachineID, agentsJSON, usageJSON, store.Ms(now)); err != nil {
		t.Fatal(err)
	}
	if _, err := s.DB.Exec(t.Context(), `INSERT INTO machine_cards (machine_id, agents, usage, usage_at) VALUES (?, ?, ?, ?)`,
		m2.MachineID, agentsJSON, usageJSON, store.Ms(now)); err != nil {
		t.Fatal(err)
	}

	res := alice.Do("GET", "/api/v2/provider-accounts", nil)
	if res.Code != 200 {
		t.Fatalf("alice provider-accounts: %s", res)
	}
	var got struct {
		Accounts []proxy.ProviderAccount `json:"accounts"`
	}
	res.JSON(&got)
	if len(got.Accounts) != 2 {
		t.Fatalf("alice got %d accounts, want 2 (only own space): %+v", len(got.Accounts), got.Accounts)
	}
	var claude *proxy.ProviderAccount
	for i := range got.Accounts {
		if got.Accounts[i].MachineID == m2.MachineID {
			t.Fatalf("alice saw bob's machine %s", m2.MachineID)
		}
		if got.Accounts[i].Provider == "claude" {
			claude = &got.Accounts[i]
		}
	}
	if claude == nil || claude.Plan != "Max" || claude.LeftPct == nil || *claude.LeftPct != 84 {
		t.Fatalf("claude account: %+v", claude)
	}
}
