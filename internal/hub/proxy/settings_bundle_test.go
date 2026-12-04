package proxy_test

import (
	"testing"

	"github.com/ly-solutions/harnessly/internal/hub/hubtest"
	"github.com/ly-solutions/harnessly/internal/hub/proxy"
	"github.com/ly-solutions/harnessly/internal/hub/store"
)

func TestSettingsBundleServesCachedAndIsolatesSpaces(t *testing.T) {
	s := hubtest.New(t, fleetOn, withWorkspace)
	alice := s.SignIn("alice@example.com")
	bob := s.SignIn("bob@example.com")
	spaceA, _ := alice.NewSpace("Alice")
	m1 := alice.Machine(spaceA, nil)
	mEmpty := alice.Machine(spaceA, nil)

	now := store.Ms(s.Clock.Now())
	bundleJSON := `{"machineId":"` + m1.MachineID + `","updatedAt":123,"agents":{"claude":{"model":"opus"},"codex":{"model":"gpt-5.4"}},"extProviders":{"providers":[{"id":"kimi-code","name":"Kimi Code","baseUrl":"https://api.kimi.example/v1","host":"api.kimi.example","api":"anthropic","preset":"kimi-code","hasKey":true,"models":[],"group":"kimi-code","isDefault":true,"managed":false,"env":[],"proxy":""}],"presets":[],"accounts":true,"launch":true}}`
	if _, err := s.DB.Exec(t.Context(),
		`INSERT INTO machine_cards (machine_id, settings_bundle, settings_bundle_at) VALUES (?, ?, ?)`,
		m1.MachineID, bundleJSON, now); err != nil {
		t.Fatal(err)
	}

	res := alice.Do("GET", "/api/v2/settings/bundle?machine="+m1.MachineID, nil)
	if res.Code != 200 {
		t.Fatalf("alice settings bundle: %s", res)
	}
	var got proxy.SettingsBundle
	res.JSON(&got)
	if !got.Cached {
		t.Fatalf("expected cached=true from hub DB, got %+v", got)
	}
	if len(got.Agents["claude"]) == 0 || len(got.Agents["codex"]) == 0 {
		t.Fatalf("expected cached agents claude+codex, got %+v", got.Agents)
	}
	if len(got.ExtProviders) == 0 {
		t.Fatalf("expected cached extProviders, got empty")
	}

	// Bob must not read Alice's machine settings bundle.
	forbidden := bob.Do("GET", "/api/v2/settings/bundle?machine="+m1.MachineID, nil)
	if forbidden.Code == 200 {
		t.Fatalf("bob unexpectedly read alice's settings bundle: %s", forbidden)
	}

	// An uncached offline machine returns an empty bundle cleanly (not 500).
	emptyRes := alice.Do("GET", "/api/v2/settings/bundle?machine="+mEmpty.MachineID, nil)
	if emptyRes.Code != 200 {
		t.Fatalf("alice empty settings bundle: %s", emptyRes)
	}
}
