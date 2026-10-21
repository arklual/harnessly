//go:build linux

package design

import "golang.org/x/sys/unix"

// renameNoReplace moves from to to, and fails with an "exists" error instead of replacing a file that is there.
func renameNoReplace(from, to string) error {
	return unix.Renameat2(unix.AT_FDCWD, from, unix.AT_FDCWD, to, unix.RENAME_NOREPLACE)
}
