package agent

import (
	"bytes"
	"crypto/ed25519"
	"crypto/rand"
	"encoding/base64"
	"encoding/binary"
	"encoding/pem"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

// The machine's git key: one Ed25519 key made once at ~/.ssh/harnessly_ed25519, offered to every host by a block in
// ~/.ssh/config, so the person adds its public half to GitHub or GitLab and the agents can clone and push. It is made
// here, in the OpenSSH key format, so the machine needs no ssh-keygen.

const (
	gitKeyName   = "harnessly_ed25519"
	sshBlockFrom = "# >>> harnessly >>>"
	sshBlockTo   = "# <<< harnessly <<<"
	sshKeyType   = "ssh-ed25519"
)

func sshString(b *bytes.Buffer, s []byte) {
	_ = binary.Write(b, binary.BigEndian, uint32(len(s)))
	b.Write(s)
}

func sshPublicBlob(pub ed25519.PublicKey) []byte {
	var b bytes.Buffer
	sshString(&b, []byte(sshKeyType))
	sshString(&b, pub)
	return b.Bytes()
}

// authorizedLine is the public key as GitHub and authorized_keys take it.
func authorizedLine(pub ed25519.PublicKey, comment string) string {
	return sshKeyType + " " + base64.StdEncoding.EncodeToString(sshPublicBlob(pub)) + " " + comment
}

// marshalOpenSSH writes an unencrypted Ed25519 private key in the format of `ssh-keygen`.
func marshalOpenSSH(priv ed25519.PrivateKey, comment string) []byte {
	pub := priv.Public().(ed25519.PublicKey)
	var check [4]byte
	_, _ = rand.Read(check[:])
	var inner bytes.Buffer
	inner.Write(check[:])
	inner.Write(check[:])
	sshString(&inner, []byte(sshKeyType))
	sshString(&inner, pub)
	sshString(&inner, priv) // seed followed by the public key, 64 bytes
	sshString(&inner, []byte(comment))
	for i := byte(1); inner.Len()%8 != 0; i++ {
		inner.WriteByte(i)
	}
	var out bytes.Buffer
	out.WriteString("openssh-key-v1\x00")
	sshString(&out, []byte("none"))
	sshString(&out, []byte("none"))
	sshString(&out, nil)
	_ = binary.Write(&out, binary.BigEndian, uint32(1))
	sshString(&out, sshPublicBlob(pub))
	sshString(&out, inner.Bytes())
	return pem.EncodeToMemory(&pem.Block{Type: "OPENSSH PRIVATE KEY", Bytes: out.Bytes()})
}

type sshReader struct {
	b   []byte
	err error
}

func (r *sshReader) u32() uint32 {
	if len(r.b) < 4 {
		r.err = errors.New("short key")
		return 0
	}
	v := binary.BigEndian.Uint32(r.b)
	r.b = r.b[4:]
	return v
}

func (r *sshReader) str() []byte {
	n := r.u32()
	if r.err != nil || uint64(n) > uint64(len(r.b)) {
		r.err = errors.New("short key")
		return nil
	}
	v := r.b[:n]
	r.b = r.b[n:]
	return v
}

// publicOfOpenSSH reads the public key out of an unencrypted Ed25519 key file, for a key whose .pub went missing.
func publicOfOpenSSH(raw []byte) (ed25519.PublicKey, error) {
	blk, _ := pem.Decode(raw)
	if blk == nil || blk.Type != "OPENSSH PRIVATE KEY" {
		return nil, errors.New("not an OpenSSH private key")
	}
	const magic = "openssh-key-v1\x00"
	if !bytes.HasPrefix(blk.Bytes, []byte(magic)) {
		return nil, errors.New("not an OpenSSH private key")
	}
	r := &sshReader{b: blk.Bytes[len(magic):]}
	cipher, kdf := r.str(), r.str()
	_ = r.str()
	if r.err != nil || string(cipher) != "none" || string(kdf) != "none" {
		return nil, errors.New("the key is encrypted or not understood")
	}
	if r.u32() != 1 {
		return nil, errors.New("more than one key in the file")
	}
	blob := &sshReader{b: r.str()}
	if r.err != nil || string(blob.str()) != sshKeyType {
		return nil, errors.New("not an Ed25519 key")
	}
	pub := blob.str()
	if blob.err != nil || len(pub) != ed25519.PublicKeySize {
		return nil, errors.New("not an Ed25519 key")
	}
	return ed25519.PublicKey(pub), nil
}

// safeComment keeps a host name fit for a key comment.
func safeComment(host string) string {
	host = strings.Map(func(r rune) rune {
		if r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z' || r >= '0' && r <= '9' || r == '.' || r == '-' || r == '_' {
			return r
		}
		return '-'
	}, host)
	if host == "" {
		host = "machine"
	}
	return "harnessly@" + host
}

// EnsureGitKey makes the git key when there is none and makes sure ssh offers it; it returns the public half. Run
// again, it changes nothing.
func EnsureGitKey(home, hostname string) (string, error) {
	dir := filepath.Join(home, ".ssh")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return "", err
	}
	privPath := filepath.Join(dir, gitKeyName)
	pubPath := privPath + ".pub"
	var line string
	if raw, err := os.ReadFile(privPath); err == nil {
		pub, err := publicOfOpenSSH(raw)
		if err != nil {
			return "", fmt.Errorf("%s exists and is not a key harnessly can read: %w", privPath, err)
		}
		if old, err := os.ReadFile(pubPath); err == nil && strings.HasPrefix(string(old), sshKeyType+" ") {
			line = strings.TrimSpace(string(old))
		} else {
			line = authorizedLine(pub, safeComment(hostname))
			if err := writePublic(pubPath, line); err != nil {
				return "", err
			}
		}
	} else if errors.Is(err, os.ErrNotExist) {
		_, priv, err := ed25519.GenerateKey(rand.Reader)
		if err != nil {
			return "", err
		}
		comment := safeComment(hostname)
		f, err := os.OpenFile(privPath, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
		if err != nil {
			return "", err
		}
		_, werr := f.Write(marshalOpenSSH(priv, comment))
		if cerr := f.Close(); werr == nil {
			werr = cerr
		}
		if werr != nil {
			_ = os.Remove(privPath)
			return "", werr
		}
		line = authorizedLine(priv.Public().(ed25519.PublicKey), comment)
		if err := writePublic(pubPath, line); err != nil {
			return "", err
		}
	} else {
		return "", err
	}
	return line, ensureSSHConfig(filepath.Join(dir, "config"))
}

// writePublic writes the .pub file the way ssh-keygen leaves it, readable by all whatever the umask.
func writePublic(path, line string) error {
	if err := os.WriteFile(path, []byte(line+"\n"), 0o644); err != nil {
		return err
	}
	return os.Chmod(path, 0o644)
}

// ensureSSHConfig adds the block that offers the key to every host, once. The person's own configuration stays as it was.
func ensureSSHConfig(path string) error {
	existing, err := os.ReadFile(path)
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		return err
	}
	if bytes.Contains(existing, []byte(sshBlockFrom)) {
		return nil
	}
	// Appended, never rewritten: nothing of the person's file can be lost.
	var b bytes.Buffer
	if len(existing) > 0 && !bytes.HasSuffix(existing, []byte("\n")) {
		b.WriteByte('\n')
	}
	if len(existing) > 0 {
		b.WriteByte('\n')
	}
	b.WriteString(sshBlockFrom + "\nHost *\n  IdentityFile ~/.ssh/" + gitKeyName + "\n" + sshBlockTo + "\n")
	f, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_APPEND, 0o600)
	if err != nil {
		return err
	}
	_, werr := f.Write(b.Bytes())
	if cerr := f.Close(); werr == nil {
		werr = cerr
	}
	return werr
}
