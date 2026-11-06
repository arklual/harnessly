package design

import (
	"bytes"
	"io"
	"strings"

	"golang.org/x/net/html"
)

// CleanTemplateBoard is a template's board as it may land on someone else's project: without scripts (the one
// exception is the board engine, <script src="./support.js">), event handlers (on*), srcdoc, and addresses that run
// (javascript:, vbscript:, file:, data: other than images). The rest of the markup is kept byte for byte.
func CleanTemplateBoard(src []byte) []byte {
	z := html.NewTokenizer(bytes.NewReader(src))
	var out bytes.Buffer
	dropScript := false // inside a script that is cut out: everything up to its end tag goes
	keepScript := false // inside the engine's script: its body goes, the tags stay
	for {
		tt := z.Next()
		if tt == html.ErrorToken {
			if z.Err() != io.EOF {
				out.Write(z.Raw())
			}
			break
		}
		raw := append([]byte(nil), z.Raw()...)
		switch tt {
		case html.StartTagToken, html.SelfClosingTagToken:
			tok := z.Token()
			if dropScript {
				continue
			}
			if tok.Data == "script" {
				if engineScript(tok) {
					keepScript = tt == html.StartTagToken
					out.Write(raw)
				} else {
					dropScript = tt == html.StartTagToken
				}
				continue
			}
			if clean, dirty := cleanTag(tok); dirty {
				raw = clean
			}
			out.Write(raw)
		case html.EndTagToken:
			name, _ := z.TagName()
			if string(name) == "script" {
				if dropScript {
					dropScript = false
					continue
				}
				keepScript = false
			}
			if !dropScript {
				out.Write(raw)
			}
		default:
			if !dropScript && !keepScript {
				out.Write(raw)
			}
		}
	}
	return out.Bytes()
}

func engineScript(t html.Token) bool {
	src, n := "", 0
	for _, a := range t.Attr {
		n++
		if a.Key == "src" {
			src = a.Val
		}
	}
	return n == 1 && src == "./support.js"
}

// cleanTag writes the tag again without the attributes that are not allowed; dirty says whether it had any.
func cleanTag(t html.Token) ([]byte, bool) {
	var kept []html.Attribute
	dirty := false
	for _, a := range t.Attr {
		k := strings.ToLower(a.Key)
		if strings.HasPrefix(k, "on") || k == "srcdoc" || (docURLAttr[k] && !safeURLValue(a.Val)) {
			dirty = true
			continue
		}
		kept = append(kept, a)
	}
	if !dirty {
		return nil, false
	}
	t.Attr = kept
	return []byte(t.String()), true
}
