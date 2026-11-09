package apps

import (
	"os"
	"path/filepath"
)

// InstallArchive installs a .hlapp: the archive's signature is checked under the deployment's policy first (VerifyArchive:
// a signature that does not match is always refused, a missing or untrusted one when the deployment requires signatures),
// then the archive is unpacked into a folder of its own and installed from it like any package. The archive and its
// signature are kept beside the installed version, so the team catalog can carry the signature on.
func (r *Registry) InstallArchive(raw []byte, sig *Signature, opt InstallOptions) (Installed, Problems, Verified, error) {
	ver, err := VerifyArchive(raw, sig, currentNetwork())
	if err != nil {
		return Installed{}, nil, ver, err
	}
	tmpRoot := filepath.Join(r.Root, "tmp")
	if err := os.MkdirAll(tmpRoot, 0o755); err != nil {
		return Installed{}, nil, ver, err
	}
	work, err := os.MkdirTemp(tmpRoot, "hlapp-")
	if err != nil {
		return Installed{}, nil, ver, err
	}
	defer os.RemoveAll(work)
	dir := filepath.Join(work, "pkg")
	if err := Unpack(raw, dir); err != nil {
		return Installed{}, nil, ver, err
	}
	got, ps, err := r.Install(dir, opt)
	if err != nil {
		return got, ps, ver, err
	}
	// The archive stays beside the version it installed; its signature too (sigOf(<dir>.hlapp)).
	kept := r.VersionDir(got.ID, got.Version) + ".hlapp"
	if err := writeFileAtomic(kept, raw); err == nil {
		keepSig(kept, raw, sig)
	}
	return got, ps, ver, nil
}

// publishedArchive is the archive a team catalog takes of an installed version: the signed .hlapp the version came from
// when it has one, else the pack of its folder.
func (r *Registry) publishedArchive(id, version, dir string) ([]byte, string, error) {
	kept := r.VersionDir(id, version) + ".hlapp"
	if sig := sigOf(kept); sig != nil {
		if raw, err := os.ReadFile(kept); err == nil && ArchiveSum(raw) == sig.SHA256 {
			return raw, sig.SHA256, nil
		}
	}
	return Pack(dir)
}
