//go:build unix

package storelink

import (
	"errors"
	"os"
	"path/filepath"
	"syscall"
)

// lockFolder takes the folder's sync lock, `<folder>/.store-sync.lock`: one runtime of a machine syncs a folder that
// several runtimes share (a team's library under /srv). errBusy when another holds it; a folder where the lock file
// cannot be made is synced without one.
func lockFolder(dir string) (func(), error) {
	f, err := os.OpenFile(filepath.Join(dir, lockName), os.O_CREATE|os.O_RDWR, 0o666)
	if err != nil {
		return func() {}, nil
	}
	if err := syscall.Flock(int(f.Fd()), syscall.LOCK_EX|syscall.LOCK_NB); err != nil {
		f.Close()
		if errors.Is(err, syscall.EWOULDBLOCK) {
			return nil, errBusy
		}
		return func() {}, nil
	}
	return func() {
		_ = syscall.Flock(int(f.Fd()), syscall.LOCK_UN)
		f.Close()
	}, nil
}
