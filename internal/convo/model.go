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

// model switches the model of a Claude: «/model id» typed into its box, then «/effort level» when the effort changes
// too. It never refuses for the agent's state and never makes the person wait for it:
//
//   - an agent at its prompt takes the change at once (the typing runs off the actor under the pane lock, as every
//     writer of a pane does) and the answer comes when it confirmed, or did not;
//   - an agent that is not started (stopped, gone, never launched, still starting) or at work (a turn, a question, a
//     permission, a message on its way) leaves the change queued on the conversation as pendingModel and answers at
//     once: the server applies it at the first moment the agent is at its prompt, before the next queued message is
//     typed (see applyPending). A change asked again replaces the one waiting.
//
// Codex has no command for it in its box that a page could rely on, so its conversations are refused unsupported.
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
	setModel, setEffort := c.modelDiff(m)
	if !setModel && !setEffort {
		// Back to what the agent runs: whatever waited is no longer wanted.
		c.dropPending()
		finish(c.recResult(now))
		return
	}
	if !c.canSwitchNow() {
		c.queueModel(m, now)
		finish(c.recResult(now))
		c.pump(now)
		return
	}
	c.dropPending()
	c.typeModel(m, setModel, setEffort, func(err error, now time.Time) {
		if err != nil {
			finish(wire.Refused(modelRefusal(err)))
			return
		}
		finish(c.recResult(now))
	})
}

// modelDiff says which of the commands the change needs, against the model on record.
func (c *conv) modelDiff(m wire.ModelCmd) (setModel, setEffort bool) {
	curModel, curEffort := "", (*wire.Effort)(nil)
	if cur := c.rec.Model; cur != nil {
		curModel, curEffort = cur.ID, cur.Effort
	}
	setModel = m.Model != curModel
	setEffort = m.Effort != nil && (setModel || curEffort == nil || *curEffort != *m.Effort)
	return setModel, setEffort
}

// canSwitchNow: the agent is at its prompt and nothing else is being typed into it or on its way.
func (c *conv) canSwitchNow() bool {
	switch c.rec.State.K {
	case wire.StateReady, wire.StateIdle:
	default:
		return false
	}
	return !c.typing && !c.switching && !c.busyGate && c.box.InFlight() == "" && c.d.Machine.Pane(c.rec.Session) != nil
}

// queueModel keeps the change until the agent can take it.
func (c *conv) queueModel(m wire.ModelCmd, now time.Time) {
	c.rec.PendingModel = &wire.PendingModel{ID: m.Model, Effort: m.Effort, Since: ms(now)}
	c.pendingTries, c.pendingAt = 0, time.Time{}
	c.touch()
}

// dropPending forgets the waiting change.
func (c *conv) dropPending() {
	if c.rec.PendingModel == nil {
		return
	}
	c.rec.PendingModel = nil
	c.pendingTries, c.pendingAt = 0, time.Time{}
	c.touch()
}

// pendingRetries: a change the agent's box refused this many times (a screen that is not at its prompt, text in the
// box) is dropped; the record then shows the model it still runs on.
const pendingRetries = 12

// applyPending takes the waiting change in hand once the agent is at its prompt. It reports whether it has the pane:
// the caller then types nothing, and the queue goes on when the change is done. It is called before every try at the
// queue, so a change asked during a turn is applied before the next queued message — and, for an agent that was not
// started, right after its launch and before its first message.
func (c *conv) applyPending(now time.Time) bool {
	p := c.rec.PendingModel
	if p == nil || c.deletedAt != 0 {
		return false
	}
	if c.switching {
		return true
	}
	if !c.pendingAt.IsZero() && now.Before(c.pendingAt) {
		return false
	}
	if !c.canSwitchNow() {
		return false
	}
	m := wire.ModelCmd{ID: c.rec.ID, Model: p.ID, Effort: p.Effort}
	setModel, setEffort := c.modelDiff(m)
	if !setModel && !setEffort {
		c.dropPending()
		return false
	}
	if !p.Applying {
		c.rec.PendingModel = &wire.PendingModel{ID: p.ID, Effort: p.Effort, Since: p.Since, Applying: true}
		c.touch()
	}
	c.typeModel(m, setModel, setEffort, func(err error, now time.Time) {
		switch {
		case err == nil:
		case errors.Is(err, typist.ErrNotAtPrompt), errors.Is(err, typist.ErrInputOccupied):
			// The screen was not what the state said: it is looked at again soon, a few times.
			c.pendingTries++
			if c.pendingTries < pendingRetries {
				c.rec.PendingModel = &wire.PendingModel{ID: p.ID, Effort: p.Effort, Since: p.Since}
				c.pendingAt = now.Add(min(time.Second<<min(c.pendingTries, 3), 10*time.Second))
				c.touch()
				return
			}
			c.dropPending()
		default:
			c.dropPending()
		}
	})
	return true
}

// typeModel types the change into the agent's box off the actor and gives the outcome to done, on the actor, once the
// record says what is true. Whatever the outcome, the queue goes on after it.
func (c *conv) typeModel(m wire.ModelCmd, setModel, setEffort bool, done func(err error, now time.Time)) {
	pane := c.d.Machine.Pane(c.rec.Session)
	if pane == nil {
		done(typist.ErrNotAtPrompt, c.d.Clock.Now())
		return
	}
	session, clock := c.rec.Session, c.d.Clock
	c.switching = true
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
		c.switching = false
		now := c.d.Clock.Now()
		c.mark, c.markConvs = 0, 0 // the answer names the first seq of what this change publishes
		err, _ := r.(error)
		partial, isPartial := r.(modelPartial)
		switch {
		case err == nil:
			c.applied(&wire.Model{ID: m.Model, Effort: m.Effort}, now)
		case isPartial && partial.model:
			c.applied(&wire.Model{ID: m.Model}, now)
		}
		if err != nil {
			c.d.Log.Warn("model not switched", "conv", c.rec.ID, "err", err)
		}
		done(err, now)
		c.read(now)
		c.pump(now)
	})
}

// applied puts the model the agent took on the record and in the log the feed draws; a waiting change is done.
func (c *conv) applied(to *wire.Model, now time.Time) {
	from := c.rec.Model
	c.rec.Model = to
	c.rec.PendingModel = nil
	c.pendingTries, c.pendingAt = 0, time.Time{}
	c.rec.ModelLog = append(c.rec.ModelLog, wire.ModelSwitch{At: ms(now), From: from, To: *to})
	if n := len(c.rec.ModelLog); n > wire.ModelLogMax {
		c.rec.ModelLog = slices.Clone(c.rec.ModelLog[n-wire.ModelLogMax:])
	}
	c.touch()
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
