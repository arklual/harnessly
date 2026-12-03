package convo

import (
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/ly-solutions/harnessly/internal/wire"
)

// A question whose options carry previews is drawn beside them, where a digit only moves the cursor and Enter picks.
// The previews come off the transcript onto the gate's options, so the answer's keys end with that Enter: with a
// digit alone the dialog stayed open, the cursor on the chosen row.
func TestQuestionWithPreviewsIsAnsweredWithEnter(t *testing.T) {
	r := newRig(t)
	r.user("ask me")
	r.busy()
	r.open()
	r.settle(wire.StateWorking)

	r.line(`"type":"assistant","message":{"role":"assistant","content":[{"type":"tool_use","id":"toolu_p1","name":"AskUserQuestion","input":{"questions":[` +
		`{"question":"Where?","header":"Target","multiSelect":false,"options":[{"label":"Here","description":"a"},{"label":"There","description":"b"}]},` +
		`{"question":"How much?","header":"Detail","multiSelect":false,"options":[{"label":"Busy only","preview":"10:00 Busy"},{"label":"Title","preview":"10:00 Sync"},{"label":"All","preview":"10:00 Sync\n  Room 7"}]}]}}]}`)
	r.pane.screen = tui(t, "claude-ask-preview-question.txt")
	r.tick(time.Second)

	items := r.snap().Questions[0].Items
	if items[0].Options[0].Preview != nil {
		t.Fatalf("a plain option got a preview: %+v", items[0].Options[0])
	}
	if p := items[1].Options[2].Preview; p == nil || *p != "10:00 Sync\n  Room 7" {
		t.Fatalf("the preview did not reach the gate: %+v", items[1].Options[2])
	}

	r.pane.calls = nil
	res := r.do(wire.AnswerCmd{OpID: "a1", ConversationID: r.id, QuestionID: "q:toolu_p1",
		Answers: []wire.QuestionAnswer{{I: 0, Choices: []int{0}}, {I: 1, Choices: []int{2}}}})
	if res.R != wire.ResultAccepted {
		t.Fatalf("answer: %+v", res)
	}
	var keys []string
	for _, c := range r.pane.calls {
		if k, ok := strings.CutPrefix(c, "keys:"); ok {
			keys = append(keys, k)
		}
	}
	if want := []string{"1", "3", "Enter", "1"}; !slices.Equal(keys, want) {
		t.Fatalf("keys %v, want %v", keys, want)
	}
}
