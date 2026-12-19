package hubproto

import (
	"bytes"
	"crypto/ed25519"
	"encoding/base64"
	"testing"
	"time"
)

// TestDeviceDialFromTheShell checks a dial header the desktop app made (native/src/device_link.rs, dial_header with the
// seed [3; 32], device dv_1, t 1700000000, nonce [9; 16]): the two sides sign and check the same message.
func TestDeviceDialFromTheShell(t *testing.T) {
	const header = "Harnessly-Ed25519 m=dv_1, t=1700000000, n=CQkJCQkJCQkJCQkJCQkJCQ, " +
		"s=BOYGSbsX3MkxX2ulqOGEdzZWIv1hsSyOca41kwowG7aiFUfoj1hiGXkScEBntl0J1_iMjn_tdQv-vUuj5EHlAg"
	priv := ed25519.NewKeyFromSeed(bytes.Repeat([]byte{3}, ed25519.SeedSize))
	pub := priv.Public().(ed25519.PublicKey)
	if got := base64.StdEncoding.EncodeToString(pub); got != "7UkoxijRwsbq6QM4kFmVYSlZJzpcY/k2NsFGFKyHN9E=" {
		t.Fatalf("public key %s differs from the shell's", got)
	}
	a, err := ParseDialHeader(header)
	if err != nil {
		t.Fatal(err)
	}
	now := time.Unix(1700000000, 0)
	if err := VerifyDeviceDial(pub, a, "hub.example.com", now); err != nil {
		t.Fatalf("the shell's dial does not verify: %v", err)
	}
	if err := VerifyDeviceDial(pub, a, "other.example.com", now); err == nil {
		t.Fatal("a dial for another host verified")
	}
	if err := VerifyDial(pub, a, "hub.example.com", now); err == nil {
		t.Fatal("a device's dial verified as a machine's")
	}
	// Ours signs what the shell checks the same way.
	h, err := SignDeviceDial(priv, "dv_1", now, "hub.example.com")
	if err != nil {
		t.Fatal(err)
	}
	b, err := ParseDialHeader(h)
	if err != nil || VerifyDeviceDial(pub, b, "hub.example.com", now) != nil {
		t.Fatalf("own dial: %v", err)
	}
}

// The tools that hand a whole task to the Freefall agent on the person's computer go under the screen grant, beside
// the step-by-step computer_* tools; an unknown computer_ name is not let through.
func TestFreefallComputerToolsNeedTheScreenGrant(t *testing.T) {
	for _, name := range []string{"computer_task", "computer_task_status", "computer_observe", "computer_stop", "computer_snapshot"} {
		if got := DeviceMCPGrant(name); got != GrantScreen {
			t.Fatalf("%s: grant %q", name, got)
		}
	}
	if got := DeviceMCPGrant("computer_drive"); got != "" {
		t.Fatalf("computer_drive must not be granted: %q", got)
	}
}
