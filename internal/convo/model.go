package convo

import (
	"errors"
	"regexp"
	"slices"
	"time"

	"github.com/ly-solutions/harnessly/internal/typist"
	"github.com/ly-solutions/harnessly/internal/wire"
)

// modelIDRe is a model id as it may be typed into the agent's box: an alias, a full id, the [1m] suffix.
var modelIDRe = regexp.MustCompile(`^[a-z0-9][a-z0-9._-]{0,63}(\[1m\])?$`)

// model switches the model of a running Claude: «/model id» typed into its box, then «/effort level» when the effort
// changes too. It answers through finish once the agent confirmed (or did not): the typing runs off the actor under
// the pane lock, as every writer of a pane does.
//
// The agent has to be at its prompt. A turn in progress is refused agent-working — Claude's own /model waits for the
// end of a turn, and a change queued behind it would show on no channel until then. Codex has no command for it in
// its box that a page could rely on, so its conversations are refused unsupported.
func (c *conv) model(m wire.ModelCmd, finish func(wire.CmdResult), now time.Time) {
	c.mark, c.markConvs = 0, 0
	if c.deletedAt != 0 {
		finish(wire.Refused(wire.RefuseNotFound))
		return
	}
	if c.rec.Provider != wire.ProviderClaude {
		finish(wire.Refused(wire.RefuseUnsupported))
		return
	}
	if !modelIDRe.MatchString(m.Model) {
		finish(wire.Refused(wire.RefuseBadRequest))
		return
	}
	if code := c.modelFits(m); code != "" {
		finish(wire.Refused(code))
		return
	}
	switch c.rec.State.K {
	case wire.StateReady, wire.StateIdle:
	case wire.StateStopped, wire.StateGone, wire.StateLaunchFailed:
		finish(wire.Refused(wire.RefuseAgentGone))
		return
	default:
		finish(wire.Refused(wire.RefuseAgentWorking))
		return
	}
	curModel, curEffort := "", (*wire.Effort)(nil)
	if cur := c.rec.Model; cur != nil {
		curModel, curEffort = cur.ID, cur.Effort
	}
	setModel := m.Model != curModel
	setEffort := m.Effort != nil && (setModel || curEffort == nil || *curEffort != *m.Effort)
	if !setModel && !setEffort {
		finish(c.recResult(now))
		return
	}
	pane := c.d.Machine.Pane(c.rec.Session)
	if pane == nil {
		finish(wire.Refused(wire.RefuseAgentGone))
		return
	}
	session, clock := c.rec.Session, c.d.Clock
	c.spawn(func() any {
		unlock := typist.Lock(session)
		defer unlock()
		if setModel {
			if err := typist.SetModel(pane, clock, m.Model); err != nil {
				return err
			}
		}
		if setEffort {
			// A model switched and an effort refused leaves the model switched: the record says what is true.
			if err := typist.SetEffort(pane, clock, *m.Effort); err != nil {
				return modelPartial{model: setModel, err: err}
			}
		}
		return nil
	}, func(r any) {
		now := c.d.Clock.Now()
		c.mark, c.markConvs = 0, 0 // the answer names the first seq of what this change publishes
		err, _ := r.(error)
		partial, isPartial := r.(modelPartial)
		switch {
		case err == nil:
			c.rec.Model = &wire.Model{ID: m.Model, Effort: m.Effort}
		case isPartial && partial.model:
			c.rec.Model = &wire.Model{ID: m.Model}
		}
		if err != nil {
			c.d.Log.Warn("model not switched", "conv", c.rec.ID, "err", err)
			if isPartial && partial.model {
				c.recResult(now)
			}
			finish(wire.Refused(modelRefusal(err)))
		} else {
			finish(c.recResult(now))
		}
		c.read(now)
		c.pump(now)
	})
}

// modelPartial is a model that took and an effort that did not.
type modelPartial struct {
	model bool
	err   error
}

func (p modelPartial) Error() string { return p.err.Error() }
func (p modelPartial) Unwrap() error { return p.err }

// modelFits checks the ask against the models the machine lists for the provider.
func (c *conv) modelFits(m wire.ModelCmd) wire.RefuseCode {
	if c.d.Models == nil {
		return ""
	}
	list := c.d.Models(c.rec.Provider)
	i := slices.IndexFunc(list, func(x wire.AgentModel) bool { return x.ID == m.Model })
	if i < 0 {
		return ""
	}
	if m.Effort != nil && !slices.Contains(list[i].Efforts, *m.Effort) {
		return wire.RefuseOptionUnknown
	}
	return ""
}

func modelRefusal(err error) wire.RefuseCode {
	switch {
	case errors.Is(err, typist.ErrNotAtPrompt), errors.Is(err, typist.ErrInputOccupied):
		return wire.RefuseAgentWorking
	case errors.Is(err, typist.ErrCommandDeclined):
		return wire.RefuseConflict
	}
	return wire.RefuseInternal
}
