package agent

import (
	"crypto/ed25519"
	"crypto/rand"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

func TestEnsureGitKey(t *testing.T) {
	home := t.TempDir()
	first, err := EnsureGitKey(home, "box.example.com")
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(first, "ssh-ed25519 ") || !strings.HasSuffix(first, " harnessly@box.example.com") {
		t.Fatalf("%q", first)
	}
	priv := filepath.Join(home, ".ssh", "harnessly_ed25519")
	for path, want := range map[string]os.FileMode{filepath.Join(home, ".ssh"): 0o700, priv: 0o600, priv + ".pub": 0o644, filepath.Join(home, ".ssh", "config"): 0o600} {
		st, err := os.Stat(path)
		if err != nil {
			t.Fatal(err)
		}
		if st.Mode().Perm() != want {
			t.Errorf("%s is %v, want %v", path, st.Mode().Perm(), want)
		}
	}
	// Once made, it stays: the same answer, the same files, one block in the config.
	rawBefore, _ := os.ReadFile(priv)
	second, err := EnsureGitKey(home, "other-name")
	if err != nil {
		t.Fatal(err)
	}
	rawAfter, _ := os.ReadFile(priv)
	if second != first || string(rawBefore) != string(rawAfter) {
		t.Errorf("the key changed: %q -> %q", first, second)
	}
	cfg, _ := os.ReadFile(filepath.Join(home, ".ssh", "config"))
	if strings.Count(string(cfg), "IdentityFile") != 1 || !strings.Contains(string(cfg), "Host *\n  IdentityFile ~/.ssh/harnessly_ed25519\n") {
		t.Errorf("config %q", cfg)
	}
	// The public half read back out of the private file is the one told.
	pub, err := publicOfOpenSSH(rawBefore)
	if err != nil || authorizedLine(pub, "harnessly@box.example.com") != first {
		t.Errorf("%v %q", err, authorizedLine(pub, "x"))
	}
	// A lost .pub is made again from the private key.
	if err := os.Remove(priv + ".pub"); err != nil {
		t.Fatal(err)
	}
	third, err := EnsureGitKey(home, "renamed")
	if err != nil || !strings.HasPrefix(third, "ssh-ed25519 ") || strings.Fields(third)[1] != strings.Fields(first)[1] {
		t.Errorf("%v %q", err, third)
	}
	if got, _ := os.ReadFile(priv + ".pub"); !strings.HasPrefix(string(got), "ssh-ed25519 ") {
		t.Errorf("pub %q", got)
	}
}

// ssh-keygen, where there is one, reads the key as its own and agrees on the public half.
func TestGitKeyIsReadBySSHKeygen(t *testing.T) {
	keygen, err := exec.LookPath("ssh-keygen")
	if err != nil {
		t.Skip("no ssh-keygen")
	}
	home := t.TempDir()
	line, err := EnsureGitKey(home, "h")
	if err != nil {
		t.Fatal(err)
	}
	out, err := exec.Command(keygen, "-y", "-f", filepath.Join(home, ".ssh", "harnessly_ed25519")).CombinedOutput()
	if err != nil {
		t.Fatalf("ssh-keygen: %v: %s", err, out)
	}
	if got := strings.Fields(string(out)); len(got) < 2 || got[0] != "ssh-ed25519" || got[1] != strings.Fields(line)[1] {
		t.Errorf("ssh-keygen says %q, the agent %q", out, line)
	}
}

func TestSSHConfigKeepsTheOwnersFile(t *testing.T) {
	home := t.TempDir()
	cfgPath := filepath.Join(home, ".ssh", "config")
	if err := os.MkdirAll(filepath.Dir(cfgPath), 0o700); err != nil {
		t.Fatal(err)
	}
	own := "Host github.com\n  User git\n  IdentityFile ~/.ssh/work"
	if err := os.WriteFile(cfgPath, []byte(own), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := EnsureGitKey(home, "h"); err != nil {
		t.Fatal(err)
	}
	got, _ := os.ReadFile(cfgPath)
	if !strings.HasPrefix(string(got), own+"\n\n# >>> harnessly >>>\nHost *\n") || !strings.HasSuffix(string(got), "# <<< harnessly <<<\n") {
		t.Errorf("%q", got)
	}
}

func TestGitKeyRefusesWhatItCannotRead(t *testing.T) {
	home := t.TempDir()
	if err := os.MkdirAll(filepath.Join(home, ".ssh"), 0o700); err != nil {
		t.Fatal(err)
	}
	priv := filepath.Join(home, ".ssh", "harnessly_ed25519")
	if err := os.WriteFile(priv, []byte("not a key"), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := EnsureGitKey(home, "h"); err == nil {
		t.Fatal("a key file that is not one was taken")
	}
	if got, _ := os.ReadFile(priv); string(got) != "not a key" {
		t.Error("the file was overwritten")
	}
}

func TestOpenSSHRoundTrip(t *testing.T) {
	pub, priv, _ := ed25519.GenerateKey(rand.Reader)
	got, err := publicOfOpenSSH(marshalOpenSSH(priv, "c"))
	if err != nil || !pub.Equal(got) {
		t.Fatalf("%v", err)
	}
	if _, err := publicOfOpenSSH([]byte("garbage")); err == nil {
		t.Error("garbage read as a key")
	}
}
