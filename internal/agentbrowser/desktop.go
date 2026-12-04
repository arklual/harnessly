package agentbrowser

import (
	"context"
	"errors"
	"strings"

	"github.com/ly-solutions/harnessly/internal/cdp"
)

// Settings saved before the desktop tunnel was removed still have this endpoint.
const retiredDesktopScheme = "desktop:"

var errRetiredDesktop = errors.New("this desktop browser is no longer available; choose another browser profile in Settings → Browser")

func dialAttached(ctx context.Context, endpoint string, handler cdp.EventHandler) (*cdp.Conn, error) {
	if strings.HasPrefix(endpoint, retiredDesktopScheme) {
		return nil, errRetiredDesktop
	}
	return cdp.Dial(ctx, endpoint, handler)
}
