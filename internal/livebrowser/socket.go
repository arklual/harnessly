package livebrowser

import (
	"context"
	"encoding/json"
	"net"
	"net/http"
	"net/url"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/coder/websocket"
	"github.com/ly-solutions/harnessly/internal/preview"
	"github.com/ly-solutions/harnessly/internal/sameorigin"
)

// The pane's socket, /api/browser/live?tab=<id>: the page's pictures come as binary messages (JPEG), everything else
// as JSON text both ways.
//
//	page → machine: {t:"open", url, w, h, dpr}  the first message: the tab's page, made when there is none
//	                {t:"nav", url} {t:"back"} {t:"fwd"} {t:"reload"} {t:"size", w, h, dpr} {t:"cast", on}
//	                {t:"mouse", k:"down"|"up"|"move", x, y, b, bs, m, c} {t:"wheel", x, y, dx, dy, m}
//	                {t:"key", k:"down"|"up", key, code, text, vk, m} {t:"text", text} {t:"copy"}
//	machine → page: {t:"ready"} {t:"page", url, title, canBack, canForward, loading} {t:"clip", text}
//	                {t:"error", text} {t:"end", why}

const (
	socketReadLimit = 64 << 10
	maxTabID        = 80
	maxTextIn       = 64 << 10
	// A frame the socket cannot send within this time is dropped: the next one is newer anyway.
	frameWrite = 3 * time.Second
)

type inbound struct {
	T    string  `json:"t"`
	URL  string  `json:"url"`
	W    int     `json:"w"`
	H    int     `json:"h"`
	DPR  float64 `json:"dpr"`
	On   bool    `json:"on"`
	K    string  `json:"k"`
	X    float64 `json:"x"`
	Y    float64 `json:"y"`
	B    string  `json:"b"`
	BS   int     `json:"bs"`
	M    int     `json:"m"`
	C    int     `json:"c"`
	DX   float64 `json:"dx"`
	DY   float64 `json:"dy"`
	Key  string  `json:"key"`
	Code string  `json:"code"`
	Text string  `json:"text"`
	VK   int     `json:"vk"`
}

// Socket serves the pane's connection to a tab.
type Socket struct {
	S *Service
	// Local are the machine's own addresses (preview.SelfAddresses); Lookup resolves names (nil for the system's).
	Local  map[string]bool
	Lookup preview.Lookup
	Log    func(level, msg string, kv ...any)
}

func (sk *Socket) log(level, msg string, kv ...any) {
	if sk.Log != nil {
		sk.Log(level, msg, kv...)
	}
}

// Refusal says why an address may not open in the live browser: "" when it may. The browser runs on the machine, so
// its servers and the private networks behind it stay with the proxy, which knows what is allowed there.
func (sk *Socket) Refusal(raw string) string {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Hostname() == "" {
		return "Give an http(s) address."
	}
	if u.User != nil {
		return "An address must not carry a user name or password."
	}
	lookup := sk.Lookup
	if lookup == nil {
		lookup = func(host string) ([]string, error) {
			ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
			defer cancel()
			addrs, err := net.DefaultResolver.LookupIPAddr(ctx, host)
			if err != nil {
				return nil, err
			}
			out := make([]string, len(addrs))
			for i, a := range addrs {
				out[i] = a.IP.String()
			}
			return out, nil
		}
	}
	switch preview.ResolvePublic(u.Hostname(), lookup, sk.Local).Error {
	case "":
		return ""
	case "not-found":
		return "The address's name does not resolve."
	default:
		return "The address leads into the machine or a private network: the pane opens such servers through the proxy."
	}
}

// ServeHTTP upgrades an authenticated request and drives the tab until either side closes.
func (sk *Socket) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if sameorigin.Refuse(w, r) {
		return
	}
	id := r.URL.Query().Get("tab")
	if id == "" || len(id) > maxTabID {
		http.Error(w, "tab is required", http.StatusBadRequest)
		return
	}
	ws, err := websocket.Accept(w, r, &websocket.AcceptOptions{InsecureSkipVerify: true, CompressionMode: websocket.CompressionDisabled})
	if err != nil {
		return
	}
	ws.SetReadLimit(socketReadLimit)
	c := &paneConn{sk: sk, ws: ws, id: id, out: make(chan []byte, 16)}
	c.run(r.Context())
}

type paneConn struct {
	sk  *Socket
	ws  *websocket.Conn
	id  string
	tab *Tab
	out chan []byte
}

func (c *paneConn) send(v any) {
	raw, err := json.Marshal(v)
	if err != nil {
		return
	}
	select {
	case c.out <- raw:
	default:
	}
}

func (c *paneConn) fail(text string) { c.send(map[string]any{"t": "error", "text": text}) }

func (c *paneConn) run(ctx context.Context) {
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	defer func() { _ = c.ws.Close(websocket.StatusNormalClosure, "") }()
	// The first message opens the tab.
	ctxOpen, cancelOpen := context.WithTimeout(ctx, 30*time.Second)
	_, data, err := c.ws.Read(ctxOpen)
	cancelOpen()
	if err != nil {
		return
	}
	var first inbound
	if json.Unmarshal(data, &first) != nil || first.T != "open" {
		_ = c.ws.Close(websocket.StatusPolicyViolation, "open first")
		return
	}
	fresh := c.sk.S.has(c.id) == nil
	tab, err := c.sk.S.Open(ctx, c.id, first.W, first.H, first.DPR)
	if err != nil {
		c.sk.log("warn", "live browser: open failed", "error", err.Error())
		c.writeNow(map[string]any{"t": "error", "text": err.Error()})
		c.writeNow(map[string]any{"t": "end", "why": "failed"})
		return
	}
	c.tab = tab
	go c.writer(ctx)
	c.send(map[string]any{"t": "ready"})
	if fresh && first.URL != "" {
		c.navigate(first.URL)
	} else if !fresh {
		if err := tab.Resize(first.W, first.H, first.DPR); err != nil {
			c.fail(err.Error())
		}
	}
	if err := tab.StartScreencast(); err != nil {
		c.fail(err.Error())
	}
	go tab.tell()
	go c.pump(ctx)
	for {
		_, data, err := c.ws.Read(ctx)
		if err != nil {
			// The pane left: the page stays for a while, for the pane that comes back (a reload), then idles out.
			c.tab.leave()
			return
		}
		var m inbound
		if json.Unmarshal(data, &m) != nil {
			continue
		}
		c.handle(m)
	}
}

func (c *paneConn) writeNow(v any) {
	raw, _ := json.Marshal(v)
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	_ = c.ws.Write(ctx, websocket.MessageText, raw)
}

// writer sends what the handlers queue.
func (c *paneConn) writer(ctx context.Context) {
	for {
		select {
		case <-ctx.Done():
			return
		case raw := <-c.out:
			wctx, cancel := context.WithTimeout(ctx, frameWrite)
			err := c.ws.Write(wctx, websocket.MessageText, raw)
			cancel()
			if err != nil {
				return
			}
		}
	}
}

// pump forwards the tab's frames and updates.
func (c *paneConn) pump(ctx context.Context) {
	for {
		select {
		case <-ctx.Done():
			return
		case <-c.tab.Ended():
			c.writeNow(map[string]any{"t": "end", "why": c.tab.Why()})
			_ = c.ws.Close(websocket.StatusNormalClosure, "")
			return
		case f := <-c.tab.Frames():
			wctx, cancel := context.WithTimeout(ctx, frameWrite)
			err := c.ws.Write(wctx, websocket.MessageBinary, f.Data)
			cancel()
			if err != nil {
				return
			}
		case info := <-c.tab.Updates():
			c.send(map[string]any{"t": "page", "url": info.URL, "title": info.Title, "canBack": info.CanBack,
				"canForward": info.CanForward, "loading": info.Loading})
		}
	}
}

func (c *paneConn) navigate(raw string) {
	if why := c.sk.Refusal(raw); why != "" {
		c.fail(why)
		return
	}
	if err := c.tab.Navigate(raw); err != nil {
		c.fail(err.Error())
	}
}

func (c *paneConn) handle(m inbound) {
	t := c.tab
	var err error
	switch m.T {
	case "nav":
		c.navigate(m.URL)
		return
	case "back":
		err = t.Back()
	case "fwd":
		err = t.Forward()
	case "reload":
		err = t.Reload()
	case "size":
		err = t.Resize(m.W, m.H, m.DPR)
	case "cast":
		if m.On {
			err = t.StartScreencast()
		} else {
			err = t.StopScreencast()
		}
	case "mouse":
		kind := map[string]string{"down": "mousePressed", "up": "mouseReleased", "move": "mouseMoved"}[m.K]
		if kind == "" {
			return
		}
		err = t.Mouse(kind, m.X, m.Y, m.B, m.BS, m.M, m.C)
	case "wheel":
		err = t.Wheel(m.X, m.Y, m.DX, m.DY, m.M)
	case "key":
		kind := map[string]string{"down": "keyDown", "up": "keyUp"}[m.K]
		if kind == "" || len(m.Key) > 32 || len(m.Code) > 32 || len(m.Text) > 16 {
			return
		}
		err = t.Key(kind, m.Key, m.Code, m.Text, m.VK, m.M)
	case "text":
		if utf8.RuneCountInString(m.Text) > maxTextIn {
			return
		}
		err = t.InsertText(m.Text)
	case "copy":
		text, cerr := t.Selection()
		if cerr == nil {
			c.send(map[string]any{"t": "clip", "text": text})
		}
		err = cerr
	default:
		return
	}
	if err != nil && m.T != "mouse" && m.T != "key" && m.T != "wheel" {
		c.fail(err.Error())
	}
}
