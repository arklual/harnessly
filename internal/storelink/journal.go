package storelink

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"

	"github.com/ly-solutions/harnessly/internal/hubproto"
)

// ErrNoJournal is a store that keeps no journal of the move of the machine's data (docs/migrations): the store inside
// the runtime, or a hub of an older version.
var ErrNoJournal = errors.New("the hub keeps no journal of the move")

// Report tells the hub's journal how the move of this machine's data goes (hubproto.MigrationReport) and returns what
// a person asked of it since. It goes with the store session; a refused session is asked again once.
func (l *Link) Report(ctx context.Context, rep hubproto.MigrationReport) (hubproto.MigrationAnswer, error) {
	var ans hubproto.MigrationAnswer
	if l == nil || l.kind != KindHub {
		return ans, ErrNoJournal
	}
	body, err := json.Marshal(rep)
	if err != nil {
		return ans, err
	}
	for attempt := 0; attempt < 2; attempt++ {
		tok, err := l.token(ctx, attempt > 0)
		if err != nil {
			return ans, err
		}
		req, err := http.NewRequestWithContext(ctx, http.MethodPost, l.base+"/migration/v1/report", bytes.NewReader(body))
		if err != nil {
			return ans, err
		}
		req.Header.Set("Authorization", "Bearer "+tok)
		req.Header.Set("Content-Type", "application/json")
		resp, err := l.hc.Do(req)
		if err != nil {
			return ans, err
		}
		raw, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
		resp.Body.Close()
		switch {
		case resp.StatusCode == http.StatusUnauthorized && attempt == 0:
			continue
		case resp.StatusCode == http.StatusNotFound || resp.StatusCode == http.StatusMethodNotAllowed:
			return ans, ErrNoJournal
		case resp.StatusCode/100 != 2:
			return ans, fmt.Errorf("the hub answered the report %d: %.200s", resp.StatusCode, raw)
		}
		// An older hub may answer an unknown route with its page: that is no journal either.
		if err := json.Unmarshal(raw, &ans); err != nil {
			return ans, ErrNoJournal
		}
		return ans, nil
	}
	return ans, errors.New("the hub refused this machine's store session")
}
