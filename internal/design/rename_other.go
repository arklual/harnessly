//go:build !linux

package design

import "os"

// renameNoReplace moves from to to, and fails with an "exists" error instead of replacing a file that is there: a
// hard link, which never replaces, then the old name removed.
func renameNoReplace(from, to string) error {
	if err := os.Link(from, to); err != nil {
		return err
	}
	return os.Remove(from)
}
