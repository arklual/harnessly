package convo

import (
	"slices"
	"strings"
	"time"

	"github.com/ly-solutions/harnessly/internal/sessionmeta"
	"github.com/ly-solutions/harnessly/internal/wire"
)

// metaEvery is how often a transcript is asked what it says about the session: the read is a stat, and the lines the
// transcript gained when it grew.
const metaEvery = 3 * time.Second

// watchMeta reads, off the actor and now and then, the effort the agent really runs on its /goal and its recap, and gives them
// back on the actor. The transcript is the only place that says them: the box shows them, the hooks do not.
func (c *conv) watchMeta(now time.Time) {
	if c.d.Meta == nil || c.deletedAt != 0 || c.rec.Provider != wire.ProviderClaude || c.rec.TranscriptPath == "" {
		return
	}
	if c.metaReading || now.Sub(c.metaAt) < metaEvery {
		return
	}
	c.metaReading, c.metaAt = true, now
	meta, path := c.d.Meta, c.rec.TranscriptPath
	c.spawn(func() any { return meta.Read(path) }, func(r any) {
		c.metaReading = false
		info, _ := r.(sessionmeta.Info)
		c.metaApply(info, c.d.Clock.Now())
	})
}

// metaApply makes the record say what the transcript says. An effort the transcript does not state stays as it was
// (the person's own pick, a launch's), and none is made up for a conversation that never had one.
func (c *conv) metaApply(info sessionmeta.Info, now time.Time) {
	if c.deletedAt != 0 {
		return
	}
	changed := false
	if m := c.rec.Model; m != nil {
		next := *m
		if e := wire.Effort(info.Effort); slices.Contains(wire.Efforts, e) {
			next.Effort = &e
		}
		// Ultracode as the transcript last said it (/effort ultracode on|off, the /effort dialog's toggle); a session
		// it never mentions keeps the record's (a launch with the `ultracode` setting, a Legacy tab launched with
		// --effort ultracode). A change that waits is the runtime's to make: the transcript of before is not believed
		// over it (a resumed agent starts without the mode, while the old «Ultracode on» is still in its transcript).
		if c.rec.PendingModel == nil {
			switch {
			case info.Ultracode == sessionmeta.On:
				next.Ultracode = true
			case info.Ultracode == sessionmeta.Off:
				next.Ultracode = false
			case c.launchUltracode:
				next.Ultracode = true
			}
		}
		if next.Ultracode != m.Ultracode || !sameEffort(next.Effort, m.Effort) {
			c.rec.Model = &next
			changed = true
		}
	}
	goal := goalOf(info.Goal)
	if (goal == nil) != (c.rec.Goal == nil) || goal != nil && *goal != *c.rec.Goal {
		c.rec.Goal = goal
		changed = true
	}
	recap := recapOf(info.Recap)
	if (recap == nil) != (c.rec.Recap == nil) || recap != nil && *recap != *c.rec.Recap {
		c.rec.Recap = recap
		changed = true
	}
	if c.setAgentTitle(info.Title) {
		changed = true
	}
	if changed {
		c.touch()
		c.flush(now, false)
	}
}

// setAgentTitle names the conversation by the agent's own title. A title the person typed (a rename) stays whatever the
// agent says; one taken from the first message, or an earlier agent title, gives way. Reports whether the record changed.
func (c *conv) setAgentTitle(text string) bool {
	title := titleOf(strings.TrimSpace(text))
	if title == "" || c.rec.TitleSource == wire.TitleFromUser || c.rec.Title == title && c.rec.TitleSource == wire.TitleFromAgent {
		return false
	}
	c.rec.Title, c.rec.TitleSource = title, wire.TitleFromAgent
	return true
}

func sameEffort(a, b *wire.Effort) bool { return a == b || a != nil && b != nil && *a == *b }

func goalOf(g *sessionmeta.Goal) *wire.Goal {
	if g == nil {
		return nil
	}
	return &wire.Goal{Text: g.Text, Status: wire.GoalStatus(g.Status), Since: wire.Ms(g.Since)}
}

func recapOf(r *sessionmeta.Recap) *wire.Recap {
	if r == nil {
		return nil
	}
	return &wire.Recap{Text: r.Text, At: wire.Ms(r.At)}
}
