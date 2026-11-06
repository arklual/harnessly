package envsetup

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"github.com/ly-solutions/harnessly/internal/hubproto"
)

// A platform may make a project's folder before its code is there (ai.ticksly.ru puts a .ticksly marker in it). Such a
// folder holds nothing of the person's, so the repository is cloned into it rather than the step failing on «not a
// clone». A folder with any file of its own is left alone.

// markerDirs are the folders a platform keeps in a project's folder.
var markerDirs = map[string]bool{".ticksly": true, ".harnessly": true}

// onlyMarkers says whether dir has no file at all, apart from what the marker folders hold.
func onlyMarkers(dir string) bool {
	es, err := os.ReadDir(dir)
	if err != nil {
		return false
	}
	for _, e := range es {
		if markerDirs[e.Name()] && e.IsDir() {
			continue
		}
		if !e.IsDir() || !emptyTree(filepath.Join(dir, e.Name())) {
			return false
		}
	}
	return true
}

// emptyTree: no file anywhere under dir (folders only).
func emptyTree(dir string) bool {
	es, err := os.ReadDir(dir)
	if err != nil {
		return false
	}
	for _, e := range es {
		if !e.IsDir() || !emptyTree(filepath.Join(dir, e.Name())) {
			return false
		}
	}
	return true
}

// cloneInto clones next to dir and moves the clone's entries in; the folder is as it was when anything fails.
func (ex *execution) cloneInto(i int, src source, dir string) {
	if msg := ex.lowDisk(ex.r.Home); msg != "" {
		ex.fail(i, msg)
		return
	}
	tmp := fmt.Sprintf("%s.harnessly-clone-%d", strings.TrimRight(dir, "/"), ex.r.now().UnixMilli())
	defer func() { _ = os.RemoveAll(ex.hostPath(tmp)) }()
	args := []string{"clone"}
	if src.Branch != "" {
		args = append(args, "--branch", src.Branch)
	}
	args = append(args, "--", src.URL, tmp)
	exit, err := ex.runLogged(i, Cmd{Name: "git", Args: args, Env: ex.baseEnv(), Timeout: gitTimeout}, "git "+strings.Join(args, " "))
	if err != nil || exit != 0 {
		ex.fail(i, "git clone не удался"+exitNote(exit, err))
		return
	}
	es, err := os.ReadDir(ex.hostPath(tmp))
	if err != nil {
		ex.fail(i, "git clone не удался: "+err.Error())
		return
	}
	var moved []string
	for _, e := range es {
		to := filepath.Join(ex.hostPath(dir), e.Name())
		if _, err := os.Lstat(to); err == nil {
			if markerDirs[e.Name()] {
				continue // the platform's own folder stays; the repository's copy of it goes with tmp
			}
			_ = os.RemoveAll(to) // an empty folder of the project, replaced by the repository's
		}
		if err := os.Rename(filepath.Join(ex.hostPath(tmp), e.Name()), to); err != nil {
			for _, m := range moved { // put the folder back as it was
				_ = os.RemoveAll(filepath.Join(ex.hostPath(dir), m))
			}
			ex.fail(i, "клон не перенесён в "+dir+": "+err.Error())
			return
		}
		moved = append(moved, e.Name())
	}
	ex.repoDirs[ex.items[i].ItemID] = dir
	ex.done(i, hubproto.EnvOK, "склонирован в "+dir)
}
