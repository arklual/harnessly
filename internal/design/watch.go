package design

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/fsnotify/fsnotify"
)

// One watcher of the library's root for everything that wants to know when a file of it changed: the listing's
// caches, the mode normaliser and the history. inotify is a watch per folder, so folders are added as they appear;
// the folders nobody needs (dependencies, git data, claims that change every few seconds) are not watched.

var unwatched = map[string]bool{"node_modules": true, ".git": true, ".claims": true}

const maxWatchedDirs = 20000

type rootWatch struct {
	// asked is the root as the library names it; root is the folder it resolves to, which the watches are on: a walk
	// does not enter a link, so a root reached through one would otherwise be watched not at all.
	asked string
	root  string
	w     *fsnotify.Watcher
	mu    sync.Mutex
	dirs  int
	// watched are the folders already watched, so a walk again (after an overflow, or of a folder just filled) adds
	// only the ones missed.
	watched  map[string]bool
	done     chan struct{}
	stopping bool
	// overflow carries "the kernel dropped events" from drainErrors to loop; one pending note is all that is needed.
	overflow chan struct{}
}

type watchState struct {
	mu        sync.Mutex
	cur       *rootWatch
	triedAt   time.Time
	listeners map[int]func(rel string)
	next      int
}

// watching is whether the root's watcher runs; it is started on first need and again a while after it failed.
func (l *Library) watching() bool {
	ws := &l.listing.watch
	ws.mu.Lock()
	defer ws.mu.Unlock()
	root := l.Root()
	if ws.cur != nil && ws.cur.asked == root {
		return true
	}
	if ws.cur != nil {
		ws.cur.close()
		ws.cur = nil
	}
	if time.Since(ws.triedAt) < 5*time.Second {
		return false
	}
	ws.triedAt = time.Now()
	rw, err := startRootWatch(root, l)
	if err != nil {
		return false
	}
	ws.cur = rw
	return true
}

// Subscribe calls fn with the path (relative to the root) of every change while the watcher runs; the returned func
// ends it. ok is false when the root cannot be watched now (it is not there yet).
func (l *Library) Subscribe(fn func(rel string)) (stop func(), ok bool) {
	ok = l.watching()
	ws := &l.listing.watch
	ws.mu.Lock()
	if ws.listeners == nil {
		ws.listeners = map[int]func(string){}
	}
	ws.next++
	id := ws.next
	ws.listeners[id] = fn
	ws.mu.Unlock()
	return func() {
		ws.mu.Lock()
		delete(ws.listeners, id)
		ws.mu.Unlock()
	}, ok
}

func (l *Library) notify(rel string) {
	l.listing.invalidatePath(rel)
	ws := &l.listing.watch
	ws.mu.Lock()
	fns := make([]func(string), 0, len(ws.listeners))
	for _, fn := range ws.listeners {
		fns = append(fns, fn)
	}
	ws.mu.Unlock()
	for _, fn := range fns {
		fn(rel)
	}
}

// lost: the watcher ended (the root went away); everything cached is read again.
func (l *Library) lost(rw *rootWatch) {
	ws := &l.listing.watch
	ws.mu.Lock()
	if ws.cur == rw {
		ws.cur = nil
	}
	ws.mu.Unlock()
	l.listing.invalidateAll()
}

// StopWatching closes the watcher (a test's cleanup).
func (l *Library) StopWatching() {
	ws := &l.listing.watch
	ws.mu.Lock()
	defer ws.mu.Unlock()
	if ws.cur != nil {
		ws.cur.close()
		ws.cur = nil
	}
}

func startRootWatch(asked string, l *Library) (*rootWatch, error) {
	root, err := filepath.EvalSymlinks(asked)
	if err != nil {
		return nil, errors.New("no library folder")
	}
	st, err := os.Stat(root)
	if err != nil || !st.IsDir() {
		return nil, errors.New("no library folder")
	}
	w, err := fsnotify.NewWatcher()
	if err != nil {
		return nil, err
	}
	rw := &rootWatch{asked: asked, root: root, w: w, done: make(chan struct{}), overflow: make(chan struct{}, 1)}
	if err := rw.addTree(root); err != nil {
		_ = w.Close()
		return nil, err
	}
	go rw.drainErrors()
	go rw.loop(l)
	return rw, nil
}

// addTree watches dir and the folders under it, links not entered.
func (rw *rootWatch) addTree(dir string) error {
	var first error
	_ = filepath.WalkDir(dir, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			if p == dir {
				first = err
			}
			return nil
		}
		if !d.IsDir() {
			return nil
		}
		if p != dir && unwatched[d.Name()] {
			return filepath.SkipDir
		}
		rw.mu.Lock()
		if rw.watched == nil {
			rw.watched = map[string]bool{}
		}
		known := rw.watched[p]
		full := !known && rw.dirs >= maxWatchedDirs
		if !known && !full {
			rw.dirs++
			rw.watched[p] = true
		}
		rw.mu.Unlock()
		if full {
			return filepath.SkipAll
		}
		if known {
			return nil
		}
		if err := rw.w.Add(p); err != nil && p == dir {
			first = err
		}
		return nil
	})
	return first
}

// forget drops a folder that went away (and the folders under it) from the watched ones, so one made again at the
// same path is watched again.
func (rw *rootWatch) forget(dir string) {
	rw.mu.Lock()
	defer rw.mu.Unlock()
	if !rw.watched[dir] {
		return
	}
	prefix := dir + string(filepath.Separator)
	for p := range rw.watched {
		if p == dir || strings.HasPrefix(p, prefix) {
			delete(rw.watched, p)
			rw.dirs--
		}
	}
}

// watchTree watches a folder of the library just filled in one go (a kit's draft), whose many writes may have run
// past the kernel's queue before the watcher saw the folders made.
func (l *Library) watchTree(dir string) {
	ws := &l.listing.watch
	ws.mu.Lock()
	rw := ws.cur
	ws.mu.Unlock()
	if rw == nil {
		return
	}
	if real, err := filepath.EvalSymlinks(dir); err == nil {
		_ = rw.addTree(real)
	}
}

func (rw *rootWatch) close() {
	rw.mu.Lock()
	rw.stopping = true
	rw.mu.Unlock()
	_ = rw.w.Close()
}

func (rw *rootWatch) loop(l *Library) {
	defer close(rw.done)
	for {
		select {
		case ev, ok := <-rw.w.Events:
			if !ok {
				rw.mu.Lock()
				stopping := rw.stopping
				rw.mu.Unlock()
				if !stopping {
					l.lost(rw)
				}
				return
			}
			if ev.Name == rw.root && ev.Has(fsnotify.Remove|fsnotify.Rename) {
				_ = rw.w.Close()
				l.lost(rw)
				return
			}
			rel, err := filepath.Rel(rw.root, ev.Name)
			if err != nil || rel == "." || strings.HasPrefix(rel, "..") {
				continue
			}
			if ev.Has(fsnotify.Create) {
				if st, err := os.Lstat(ev.Name); err == nil && st.IsDir() && !unwatched[filepath.Base(ev.Name)] {
					_ = rw.addTree(ev.Name)
				}
			}
			if ev.Has(fsnotify.Remove | fsnotify.Rename) {
				rw.forget(ev.Name)
			}
			l.notify(rel)
		case <-rw.overflow:
			// The kernel dropped events, the creation of folders among them: walk again for the folders missed.
			_ = rw.addTree(rw.root)
			l.listing.invalidateAll()
			l.notify(".")
		}
	}
}

// drainErrors reads the watcher's errors on a goroutine of its own. fsnotify sends an error while it holds the lock
// that Add and Close take, and Errors is not buffered: when the only reader, loop, was itself inside Add (walking a
// new folder) or the owner was inside Close, the three waited for each other for good. Nothing here may wait on
// anything but the channel, so the sender is never held up.
func (rw *rootWatch) drainErrors() {
	for err := range rw.w.Errors {
		if errors.Is(err, fsnotify.ErrEventOverflow) {
			select {
			case rw.overflow <- struct{}{}:
			default:
			}
		}
	}
}

// listingCache keeps what the listing reads from disk until the watcher sees it change.
type listingCache struct {
	watch watchState

	mu       sync.Mutex
	gen      uint64
	refGen   map[string]uint64
	versions map[string]versionEntry
	arts     map[string]artEntry
	refsList []string
	refsGen  uint64
	refsAt   uint64
	refsOK   bool
}

type versionEntry struct {
	v   int64
	at  time.Time
	gen uint64
}

type artEntry struct {
	a   *Artifact
	gen uint64
}

func (c *listingCache) init() {
	if c.versions == nil {
		c.versions = map[string]versionEntry{}
		c.arts = map[string]artEntry{}
		c.refGen = map[string]uint64{}
	}
}

// genOf is the generation of a ref: a change under it or anywhere at once moves it on.
func (c *listingCache) genOf(ref string) uint64 { return c.gen + c.refGen[ref] }

func (c *listingCache) invalidateAll() {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.init()
	c.gen++
}

func (c *listingCache) invalidatePath(rel string) {
	first, _, _ := strings.Cut(filepath.ToSlash(rel), "/")
	c.mu.Lock()
	defer c.mu.Unlock()
	c.init()
	if rel == "." || first == "" {
		c.gen++
		return
	}
	if !strings.Contains(filepath.ToSlash(rel), "/") {
		c.refsGen++
	}
	if IsLibraryID(first) {
		c.refGen[first]++
	}
}

func (c *listingCache) version(ref string, maxAge time.Duration, watching bool, compute func() int64) int64 {
	c.mu.Lock()
	c.init()
	g := c.genOf(ref)
	e, ok := c.versions[ref]
	c.mu.Unlock()
	if ok && ((watching && e.gen == g) || (!watching && time.Since(e.at) < maxAge)) {
		return e.v
	}
	v := compute()
	c.mu.Lock()
	c.versions[ref] = versionEntry{v: v, at: time.Now(), gen: g}
	c.mu.Unlock()
	return v
}

func (c *listingCache) artifact(ref string, watching bool, compute func() *Artifact) *Artifact {
	if !watching {
		return compute()
	}
	c.mu.Lock()
	c.init()
	g := c.genOf(ref)
	e, ok := c.arts[ref]
	c.mu.Unlock()
	if ok && e.gen == g {
		return e.a
	}
	a := compute()
	c.mu.Lock()
	c.arts[ref] = artEntry{a: a, gen: g}
	c.mu.Unlock()
	return a
}

func (c *listingCache) refs(watching bool, compute func() []string) []string {
	if !watching {
		return compute()
	}
	c.mu.Lock()
	c.init()
	g := c.gen + c.refsGen
	if c.refsOK && c.refsAt == g {
		out := c.refsList
		c.mu.Unlock()
		return out
	}
	c.mu.Unlock()
	refs := compute()
	c.mu.Lock()
	c.refsList, c.refsOK, c.refsAt = refs, true, g
	c.mu.Unlock()
	return refs
}

// ListingGen is a number that moves whenever the watcher sees anything change under a project's folder (or cannot tell
// where): what was read from the folder at one number is still so at the same number. ok is false while the folder is
// not watched, and then nothing read from it may be kept. Ask for it before reading, so a change during the read is
// not lost.
func (l *Library) ListingGen(ref string) (gen uint64, ok bool) {
	if !l.watching() {
		return 0, false
	}
	c := &l.listing
	c.mu.Lock()
	defer c.mu.Unlock()
	c.init()
	return c.genOf(ref), true
}

// Refresh drops what the listing remembers of the folder: files were put in or taken out of it by someone other than the
// library (the hub bringing a project up to a new revision, HRN-1004), and the watcher may not have said so yet.
func (l *Library) Refresh() { l.listing.invalidateAll() }
