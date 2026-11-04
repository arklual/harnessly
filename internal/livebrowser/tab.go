package livebrowser

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"math"
	"sync"
	"time"
)

// Info is what the pane shows of the page besides its picture.
type Info struct {
	URL        string `json:"url"`
	Title      string `json:"title"`
	CanBack    bool   `json:"canBack"`
	CanForward bool   `json:"canForward"`
	Loading    bool   `json:"loading"`
}

// Frame is one picture of the page: JPEG bytes and the page's CSS size they show.
type Frame struct {
	Data   []byte
	Width  int
	Height int
}

// Tab is one page of the browser, shown in one browser tab of the pane.
type Tab struct {
	ID        string
	conn      *conn
	targetID  string
	sessionID string
	mainFrame string

	mu      sync.Mutex
	width   int
	height  int
	scale   float64
	loading bool
	casting bool
	closed  bool
	onClose func()
	// leaveTimer closes the page when no pane came back for it.
	leaveTimer *time.Timer

	// frames carries the latest picture only: a pane that lags gets the newest, not the backlog. updates carries the
	// latest Info the same way. ended is closed when the tab is gone, with the reason in why.
	frames  chan Frame
	updates chan Info
	ended   chan struct{}
	endOnce sync.Once
	why     string
	stop    func()
}

const (
	callTimeout = 15 * time.Second
	jpegQuality = 70
	minSize     = 200
	maxSize     = 4096
)

func clampSize(n, fallback int) int {
	if n <= 0 {
		return fallback
	}
	return int(math.Max(minSize, math.Min(maxSize, float64(n))))
}

func clampScale(s float64) float64 {
	if s <= 0 || math.IsNaN(s) || math.IsInf(s, 0) {
		return 1
	}
	return math.Max(1, math.Min(3, s))
}

func newTab(ctx context.Context, c *conn, id string, width, height int, scale float64) (*Tab, error) {
	ctx, cancel := context.WithTimeout(ctx, callTimeout)
	defer cancel()
	t := &Tab{ID: id, conn: c, width: clampSize(width, 1280), height: clampSize(height, 800), scale: clampScale(scale),
		frames: make(chan Frame, 1), updates: make(chan Info, 1), ended: make(chan struct{})}
	var created struct {
		TargetID string `json:"targetId"`
	}
	if err := c.Call(ctx, "", "Target.createTarget", map[string]any{"url": "about:blank"}, &created); err != nil {
		return nil, err
	}
	t.targetID = created.TargetID
	var attached struct {
		SessionID string `json:"sessionId"`
	}
	if err := c.Call(ctx, "", "Target.attachToTarget", map[string]any{"targetId": t.targetID, "flatten": true}, &attached); err != nil {
		_ = c.Call(ctx, "", "Target.closeTarget", map[string]any{"targetId": t.targetID}, nil)
		return nil, err
	}
	t.sessionID = attached.SessionID
	events, stop := c.Listen(t.sessionID, 64)
	t.stop = stop
	go t.listen(events)
	for _, step := range []struct {
		method string
		params map[string]any
	}{
		{"Page.enable", nil},
		{"Runtime.enable", nil},
		{"Emulation.setFocusEmulationEnabled", map[string]any{"enabled": true}},
		{"Browser.setDownloadBehavior", map[string]any{"behavior": "deny"}},
		// A window a page opens becomes this page's navigation (see listen): nothing opens out of sight.
		{"Target.setAutoAttach", map[string]any{"autoAttach": true, "waitForDebuggerOnStart": false, "flatten": true}},
	} {
		if err := c.Call(ctx, t.sessionID, step.method, step.params, nil); err != nil && step.method != "Browser.setDownloadBehavior" {
			t.Close()
			return nil, err
		}
	}
	if err := t.metrics(ctx); err != nil {
		t.Close()
		return nil, err
	}
	var tree struct {
		FrameTree struct {
			Frame struct {
				ID string `json:"id"`
			} `json:"frame"`
		} `json:"frameTree"`
	}
	if err := c.Call(ctx, t.sessionID, "Page.getFrameTree", nil, &tree); err == nil {
		t.mainFrame = tree.FrameTree.Frame.ID
	}
	return t, nil
}

func (t *Tab) call(method string, params any, result any) error {
	ctx, cancel := context.WithTimeout(context.Background(), callTimeout)
	defer cancel()
	return t.conn.Call(ctx, t.sessionID, method, params, result)
}

func (t *Tab) metrics(ctx context.Context) error {
	t.mu.Lock()
	w, h, s := t.width, t.height, t.scale
	t.mu.Unlock()
	return t.conn.Call(ctx, t.sessionID, "Emulation.setDeviceMetricsOverride",
		map[string]any{"width": w, "height": h, "deviceScaleFactor": s, "mobile": false}, nil)
}

// Frames is the page's pictures, the newest only.
func (t *Tab) Frames() <-chan Frame { return t.frames }

// Updates is what changed about the page, the newest only.
func (t *Tab) Updates() <-chan Info { return t.updates }

// Ended is closed when the tab is gone; Why says why.
func (t *Tab) Ended() <-chan struct{} { return t.ended }

func (t *Tab) Why() string {
	t.mu.Lock()
	defer t.mu.Unlock()
	return t.why
}

func (t *Tab) end(why string) {
	t.endOnce.Do(func() {
		t.mu.Lock()
		t.why = why
		t.closed = true
		onClose := t.onClose
		if t.leaveTimer != nil {
			t.leaveTimer.Stop()
		}
		t.mu.Unlock()
		if t.stop != nil {
			t.stop()
		}
		close(t.ended)
		if onClose != nil {
			onClose()
		}
	})
}

// gone: the browser died under the tab.
func (t *Tab) gone() { t.end("the browser ended") }

// leaveGrace is how long a page stays after its pane left: a reload of the pane finds it again.
const leaveGrace = 2 * time.Minute

// leave: the pane's socket closed; the page stays for leaveGrace, its pictures stop.
func (t *Tab) leave() {
	t.mu.Lock()
	if t.leaveTimer != nil {
		t.leaveTimer.Stop()
	}
	t.leaveTimer = time.AfterFunc(leaveGrace, t.Close)
	t.mu.Unlock()
	_ = t.StopScreencast()
}

// rejoin: a pane took the page again.
func (t *Tab) rejoin() {
	t.mu.Lock()
	if t.leaveTimer != nil {
		t.leaveTimer.Stop()
		t.leaveTimer = nil
	}
	t.mu.Unlock()
}

// Close ends the page.
func (t *Tab) Close() {
	t.mu.Lock()
	closed := t.closed
	t.mu.Unlock()
	if !closed {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		_ = t.conn.Call(ctx, "", "Target.closeTarget", map[string]any{"targetId": t.targetID}, nil)
		cancel()
	}
	t.end("closed")
}

func (t *Tab) listen(events <-chan Event) {
	for {
		select {
		case <-t.ended:
			return
		case <-t.conn.Done():
			t.gone()
			return
		case ev, ok := <-events:
			if !ok {
				return
			}
			t.handle(ev)
		}
	}
}

func (t *Tab) handle(ev Event) {
	switch ev.Method {
	case "Page.screencastFrame":
		var p struct {
			Data      string `json:"data"`
			SessionID int    `json:"sessionId"`
			Metadata  struct {
				DeviceWidth  float64 `json:"deviceWidth"`
				DeviceHeight float64 `json:"deviceHeight"`
			} `json:"metadata"`
		}
		if json.Unmarshal(ev.Params, &p) != nil {
			return
		}
		_ = t.call("Page.screencastFrameAck", map[string]any{"sessionId": p.SessionID}, nil)
		data, err := base64.StdEncoding.DecodeString(p.Data)
		if err != nil {
			return
		}
		t.offer(Frame{Data: data, Width: int(p.Metadata.DeviceWidth), Height: int(p.Metadata.DeviceHeight)})
	case "Page.frameStartedLoading", "Page.frameStoppedLoading", "Page.frameNavigated", "Page.navigatedWithinDocument", "Page.loadEventFired":
		var p struct {
			FrameID string `json:"frameId"`
			Frame   struct {
				ID       string `json:"id"`
				ParentID string `json:"parentId"`
			} `json:"frame"`
		}
		_ = json.Unmarshal(ev.Params, &p)
		id := p.FrameID
		if id == "" {
			id = p.Frame.ID
		}
		if ev.Method == "Page.frameNavigated" && p.Frame.ParentID != "" {
			return
		}
		if id != "" && t.mainFrame != "" && id != t.mainFrame && ev.Method != "Page.loadEventFired" {
			return
		}
		t.mu.Lock()
		switch ev.Method {
		case "Page.frameStartedLoading":
			t.loading = true
		case "Page.frameStoppedLoading", "Page.loadEventFired":
			t.loading = false
		}
		t.mu.Unlock()
		go t.tell()
	case "Page.javascriptDialogOpening":
		// The page's own dialogs have no window here: an alert is read and closed, a question answered «no».
		var p struct {
			Type string `json:"type"`
		}
		_ = json.Unmarshal(ev.Params, &p)
		_ = t.call("Page.handleJavaScriptDialog", map[string]any{"accept": p.Type == "alert"}, nil)
	case "Target.attachedToTarget":
		// A window the page opened (target=_blank): this page goes there instead, and the window closes.
		var p struct {
			SessionID  string `json:"sessionId"`
			TargetInfo struct {
				TargetID string `json:"targetId"`
				Type     string `json:"type"`
				URL      string `json:"url"`
				OpenerID string `json:"openerId"`
			} `json:"targetInfo"`
		}
		if json.Unmarshal(ev.Params, &p) != nil || p.TargetInfo.Type != "page" || p.TargetInfo.OpenerID == "" {
			return
		}
		go func() {
			url := p.TargetInfo.URL
			if url == "" || url == "about:blank" {
				// The window's address comes a moment after it opens.
				time.Sleep(300 * time.Millisecond)
				var info struct {
					TargetInfo struct {
						URL string `json:"url"`
					} `json:"targetInfo"`
				}
				ctx, cancel := context.WithTimeout(context.Background(), callTimeout)
				_ = t.conn.Call(ctx, "", "Target.getTargetInfo", map[string]any{"targetId": p.TargetInfo.TargetID}, &info)
				cancel()
				url = info.TargetInfo.URL
			}
			ctx, cancel := context.WithTimeout(context.Background(), callTimeout)
			_ = t.conn.Call(ctx, "", "Target.closeTarget", map[string]any{"targetId": p.TargetInfo.TargetID}, nil)
			cancel()
			if url != "" && url != "about:blank" {
				_ = t.Navigate(url)
			}
		}()
	}
}

func (t *Tab) offer(f Frame) {
	for {
		select {
		case t.frames <- f:
			return
		default:
			select {
			case <-t.frames:
			default:
			}
		}
	}
}

// tell sends the page's current Info to the pane.
func (t *Tab) tell() {
	info, err := t.Info()
	if err != nil {
		return
	}
	for {
		select {
		case t.updates <- info:
			return
		default:
			select {
			case <-t.updates:
			default:
			}
		}
	}
}

// Info reads the page's address, title and history from the browser.
func (t *Tab) Info() (Info, error) {
	var h struct {
		CurrentIndex int `json:"currentIndex"`
		Entries      []struct {
			URL   string `json:"url"`
			Title string `json:"title"`
		} `json:"entries"`
	}
	if err := t.call("Page.getNavigationHistory", nil, &h); err != nil {
		return Info{}, err
	}
	t.mu.Lock()
	loading := t.loading
	t.mu.Unlock()
	info := Info{Loading: loading}
	if h.CurrentIndex >= 0 && h.CurrentIndex < len(h.Entries) {
		info.URL = h.Entries[h.CurrentIndex].URL
		info.Title = h.Entries[h.CurrentIndex].Title
		info.CanBack = h.CurrentIndex > 0
		info.CanForward = h.CurrentIndex < len(h.Entries)-1
	}
	return info, nil
}

// Navigate opens an address.
func (t *Tab) Navigate(url string) error {
	var r struct {
		ErrorText string `json:"errorText"`
	}
	if err := t.call("Page.navigate", map[string]any{"url": url}, &r); err != nil {
		return err
	}
	if r.ErrorText != "" {
		return errors.New(r.ErrorText)
	}
	return nil
}

// Back and Forward step through the page's history; Reload loads it again.
func (t *Tab) Back() error    { return t.step(-1) }
func (t *Tab) Forward() error { return t.step(1) }
func (t *Tab) Reload() error  { return t.call("Page.reload", nil, nil) }

func (t *Tab) step(by int) error {
	var h struct {
		CurrentIndex int `json:"currentIndex"`
		Entries      []struct {
			ID int `json:"id"`
		} `json:"entries"`
	}
	if err := t.call("Page.getNavigationHistory", nil, &h); err != nil {
		return err
	}
	at := h.CurrentIndex + by
	if at < 0 || at >= len(h.Entries) {
		return nil
	}
	return t.call("Page.navigateToHistoryEntry", map[string]any{"entryId": h.Entries[at].ID}, nil)
}

// Resize gives the page a new CSS size and pixel scale; the screencast follows.
func (t *Tab) Resize(width, height int, scale float64) error {
	t.mu.Lock()
	t.width, t.height, t.scale = clampSize(width, t.width), clampSize(height, t.height), clampScale(scale)
	casting := t.casting
	t.mu.Unlock()
	ctx, cancel := context.WithTimeout(context.Background(), callTimeout)
	defer cancel()
	if err := t.metrics(ctx); err != nil {
		return err
	}
	if casting {
		return t.StartScreencast()
	}
	return nil
}

// StartScreencast asks for the page's pictures as they change; one that runs is started over (a new size).
func (t *Tab) StartScreencast() error {
	t.mu.Lock()
	was := t.casting
	t.casting = true
	w, h, s := t.width, t.height, t.scale
	t.mu.Unlock()
	if was {
		_ = t.call("Page.stopScreencast", nil, nil)
	}
	return t.call("Page.startScreencast", map[string]any{
		"format": "jpeg", "quality": jpegQuality,
		"maxWidth": int(float64(w) * s), "maxHeight": int(float64(h) * s), "everyNthFrame": 1,
	}, nil)
}

// StopScreencast ends the pictures while nobody looks.
func (t *Tab) StopScreencast() error {
	t.mu.Lock()
	t.casting = false
	t.mu.Unlock()
	return t.call("Page.stopScreencast", nil, nil)
}

// Mouse sends a pointer event: kind is mousePressed, mouseReleased or mouseMoved; x and y are CSS pixels.
func (t *Tab) Mouse(kind string, x, y float64, button string, buttons, modifiers, clicks int) error {
	if button == "" {
		button = "none"
	}
	return t.call("Input.dispatchMouseEvent", map[string]any{
		"type": kind, "x": x, "y": y, "button": button, "buttons": buttons, "modifiers": modifiers, "clickCount": clicks,
	}, nil)
}

// Wheel scrolls at a point.
func (t *Tab) Wheel(x, y, dx, dy float64, modifiers int) error {
	return t.call("Input.dispatchMouseEvent", map[string]any{
		"type": "mouseWheel", "x": x, "y": y, "deltaX": dx, "deltaY": dy, "modifiers": modifiers,
	}, nil)
}

// Key sends a key: kind is keyDown or keyUp; text is what a printable key types.
func (t *Tab) Key(kind, key, code, text string, vk, modifiers int) error {
	params := map[string]any{"type": kind, "key": key, "code": code, "modifiers": modifiers, "windowsVirtualKeyCode": vk, "nativeVirtualKeyCode": vk}
	if kind == "keyDown" && text != "" {
		params["text"] = text
		params["unmodifiedText"] = text
	}
	return t.call("Input.dispatchKeyEvent", params, nil)
}

// InsertText types text as one piece (a paste, an IME's composition).
func (t *Tab) InsertText(text string) error {
	return t.call("Input.insertText", map[string]any{"text": text}, nil)
}

// Selection is the text the page has selected, for the person's clipboard.
func (t *Tab) Selection() (string, error) {
	var r struct {
		Result struct {
			Value string `json:"value"`
		} `json:"result"`
	}
	err := t.call("Runtime.evaluate", map[string]any{
		"expression":    "(function(){const a=document.activeElement;if(a&&(a.tagName==='INPUT'||a.tagName==='TEXTAREA')&&a.selectionStart!==a.selectionEnd)return a.value.slice(a.selectionStart,a.selectionEnd);return String(window.getSelection())})()",
		"returnByValue": true,
	}, &r)
	return r.Result.Value, err
}

// Evaluate runs an expression in the page and returns its value as JSON.
func (t *Tab) Evaluate(expression string, result any) error {
	var r struct {
		Result struct {
			Value json.RawMessage `json:"value"`
		} `json:"result"`
		ExceptionDetails *struct {
			Text string `json:"text"`
		} `json:"exceptionDetails"`
	}
	if err := t.call("Runtime.evaluate", map[string]any{"expression": expression, "returnByValue": true, "awaitPromise": true}, &r); err != nil {
		return err
	}
	if r.ExceptionDetails != nil {
		return errors.New("the page's script failed: " + r.ExceptionDetails.Text)
	}
	if result != nil && len(r.Result.Value) > 0 {
		return json.Unmarshal(r.Result.Value, result)
	}
	return nil
}
