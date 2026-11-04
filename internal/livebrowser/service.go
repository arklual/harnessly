package livebrowser

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"
)

// Config is how the service runs the browser.
type Config struct {
	// DataDir is the runtime's data directory: the browser's profile (cookies, sign-ins) lives in its live-browser/.
	// One runtime is one person on one machine, so the profile is theirs alone.
	DataDir string
	// Binary is the browser to run; empty looks for google-chrome, chromium and their variants on PATH.
	Binary string
	// ExtraArgs are added to the browser's command line (RUNTIME_LIVE_BROWSER_ARGS).
	ExtraArgs []string
	// MaxTabs bounds the pages open at once; a tab past it is refused.
	MaxTabs int
	// IdleAfter closes the browser once no tab has been open for this long.
	IdleAfter time.Duration
	// Nice lowers the browser's priority (0 keeps it).
	Nice int
	// Log takes the service's notes.
	Log func(level, msg string, kv ...any)
}

const (
	defaultMaxTabs   = 4
	defaultIdleAfter = 3 * time.Minute
	startTimeout     = 20 * time.Second
)

var chromeNames = []string{"google-chrome", "google-chrome-stable", "chromium", "chromium-browser"}

// Service owns the one browser of the runtime: started on the first tab, closed when idle or when it dies.
type Service struct {
	cfg Config

	mu      sync.Mutex
	cmd     *exec.Cmd
	exited  chan struct{}
	conn    *conn
	tabs    map[string]*Tab
	idle    *time.Timer
	starts  int
	lookup  func(string) (string, error)
	runtime func(context.Context, *Service) error
}

// New is a service with the defaults filled in.
func New(cfg Config) *Service {
	if cfg.MaxTabs <= 0 {
		cfg.MaxTabs = defaultMaxTabs
	}
	if cfg.IdleAfter <= 0 {
		cfg.IdleAfter = defaultIdleAfter
	}
	if cfg.Log == nil {
		cfg.Log = func(string, string, ...any) {}
	}
	return &Service{cfg: cfg, tabs: map[string]*Tab{}, lookup: exec.LookPath}
}

// Available says whether a browser binary is on this machine.
func (s *Service) Available() bool {
	_, err := s.binary()
	return err == nil
}

func (s *Service) binary() (string, error) {
	if s.cfg.Binary != "" {
		return s.lookup(s.cfg.Binary)
	}
	for _, name := range chromeNames {
		if path, err := s.lookup(name); err == nil {
			return path, nil
		}
	}
	return "", errors.New("no Chrome or Chromium on this machine")
}

// ProfileDir is where the browser keeps the person's cookies and sign-ins.
func (s *Service) ProfileDir() string { return filepath.Join(s.cfg.DataDir, "live-browser", "profile") }

func (s *Service) args(profile string) []string {
	args := []string{
		"--headless=new", "--remote-debugging-port=0", "--remote-allow-origins=*",
		"--user-data-dir=" + profile,
		"--no-first-run", "--no-default-browser-check", "--disable-session-crashed-bubble",
		"--disable-dev-shm-usage", "--disable-gpu", "--disable-background-networking",
		"--disable-component-update", "--disable-sync", "--disable-breakpad", "--no-pings",
		"--disable-features=Translate,MediaRouter,OptimizationHints",
		"--renderer-process-limit=" + strconv.Itoa(s.cfg.MaxTabs),
		"--window-size=1280,800", "--lang=ru-RU", "--hide-scrollbars=false",
		"--autoplay-policy=user-gesture-required", "--mute-audio",
	}
	return append(args, s.cfg.ExtraArgs...)
}

var devToolsLine = regexp.MustCompile(`DevTools listening on (ws://\S+)`)

// start launches the browser and connects to it; the lock is held.
func (s *Service) startLocked(ctx context.Context) error {
	bin, err := s.binary()
	if err != nil {
		return err
	}
	profile := s.ProfileDir()
	if err := os.MkdirAll(profile, 0o700); err != nil {
		return err
	}
	// A lock of a browser that was killed keeps a new one from using the profile.
	_ = os.Remove(filepath.Join(profile, "SingletonLock"))
	name, args := bin, s.args(profile)
	if s.cfg.Nice > 0 {
		if nice, err := s.lookup("nice"); err == nil {
			name, args = nice, append([]string{"-n", strconv.Itoa(s.cfg.Nice), bin}, args...)
		}
	}
	// #nosec G204 -- the browser and its fixed flags; nothing of a request reaches the command line.
	cmd := exec.Command(name, args...)
	cmd.Env = append(os.Environ(), "HOME="+s.cfg.DataDir)
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	stderr, err := cmd.StderrPipe()
	if err != nil {
		return err
	}
	if err := cmd.Start(); err != nil {
		return err
	}
	exited := make(chan struct{})
	wsURL := make(chan string, 1)
	go func() {
		sc := bufio.NewScanner(stderr)
		sc.Buffer(make([]byte, 64<<10), 1<<20)
		found := false
		for sc.Scan() {
			line := sc.Text()
			if !found {
				if m := devToolsLine.FindStringSubmatch(line); m != nil {
					found = true
					wsURL <- m[1]
				}
			}
		}
		_ = cmd.Wait()
		close(exited)
	}()
	var url string
	select {
	case url = <-wsURL:
	case <-exited:
		return errors.New("the browser exited at start")
	case <-time.After(startTimeout):
		killGroup(cmd, exited)
		return errors.New("the browser did not start in time")
	case <-ctx.Done():
		killGroup(cmd, exited)
		return ctx.Err()
	}
	c, err := dial(ctx, url)
	if err != nil {
		killGroup(cmd, exited)
		return fmt.Errorf("the browser's DevTools socket: %w", err)
	}
	s.cmd, s.exited, s.conn = cmd, exited, c
	s.starts++
	s.cfg.Log("info", "live browser started", "pid", cmd.Process.Pid, "binary", bin)
	go func() {
		select {
		case <-exited:
		case <-c.Done():
		}
		s.mu.Lock()
		var tabs []*Tab
		if s.cmd == cmd {
			s.cfg.Log("info", "live browser ended")
			tabs = s.dropLocked()
		}
		s.mu.Unlock()
		endAll(tabs)
	}()
	return nil
}

// killGroup ends the browser and its helpers: a term, and a kill for what is still there after a moment. With exited
// it waits for the process to go, so its profile is quiet when the caller moves on.
func killGroup(cmd *exec.Cmd, exited <-chan struct{}) {
	if cmd.Process == nil {
		return
	}
	_ = syscall.Kill(-cmd.Process.Pid, syscall.SIGTERM)
	if exited == nil {
		go func() {
			time.Sleep(3 * time.Second)
			_ = syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL)
		}()
		return
	}
	select {
	case <-exited:
	case <-time.After(3 * time.Second):
		_ = syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL)
		select {
		case <-exited:
		case <-time.After(2 * time.Second):
		}
	}
}

// dropLocked forgets the browser and returns its tabs, which the caller ends once the lock is released (a tab's end
// tells the service, which takes the lock).
func (s *Service) dropLocked() []*Tab {
	if s.conn != nil {
		s.conn.Close()
	}
	if s.cmd != nil {
		killGroup(s.cmd, s.exited)
	}
	tabs := make([]*Tab, 0, len(s.tabs))
	for _, t := range s.tabs {
		tabs = append(tabs, t)
	}
	s.tabs = map[string]*Tab{}
	s.cmd, s.exited, s.conn = nil, nil, nil
	if s.idle != nil {
		s.idle.Stop()
		s.idle = nil
	}
	return tabs
}

func endAll(tabs []*Tab) {
	for _, t := range tabs {
		t.gone()
	}
}

// Close stops the browser.
func (s *Service) Close() {
	s.mu.Lock()
	tabs := s.dropLocked()
	s.mu.Unlock()
	endAll(tabs)
}

// Open gives a tab for the id (the pane's tab), starting the browser when it is not running. A tab that already exists
// is returned as it is: a page survives a reload of the pane. Past MaxTabs, the request is refused.
func (s *Service) Open(ctx context.Context, id string, width, height int, scale float64) (*Tab, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if t := s.tabs[id]; t != nil {
		t.rejoin()
		return t, nil
	}
	if len(s.tabs) >= s.cfg.MaxTabs {
		return nil, fmt.Errorf("%d pages are open already: close one", s.cfg.MaxTabs)
	}
	if s.conn == nil {
		if err := s.startLocked(ctx); err != nil {
			return nil, err
		}
	}
	if s.idle != nil {
		s.idle.Stop()
		s.idle = nil
	}
	t, err := newTab(ctx, s.conn, id, width, height, scale)
	if err != nil {
		return nil, err
	}
	t.onClose = func() { s.forget(id, t) }
	s.tabs[id] = t
	return t, nil
}

// forget drops a tab and starts the idle count when it was the last.
func (s *Service) forget(id string, t *Tab) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.tabs[id] != t {
		return
	}
	delete(s.tabs, id)
	if len(s.tabs) == 0 && s.conn != nil && s.idle == nil {
		s.idle = time.AfterFunc(s.cfg.IdleAfter, func() {
			s.mu.Lock()
			var tabs []*Tab
			if len(s.tabs) == 0 && s.conn != nil {
				s.cfg.Log("info", "live browser idle: closing")
				tabs = s.dropLocked()
			}
			s.mu.Unlock()
			endAll(tabs)
		})
	}
}

// has is the tab of the id, nil for none.
func (s *Service) has(id string) *Tab {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.tabs[id]
}

// Tabs is how many pages are open.
func (s *Service) Tabs() int {
	s.mu.Lock()
	defer s.mu.Unlock()
	return len(s.tabs)
}

// Running says whether the browser is up.
func (s *Service) Running() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.conn != nil
}

// EnvArgs reads a flag list from the environment: words split on spaces.
func EnvArgs(value string) []string { return strings.Fields(value) }
