package sources_test

import (
	"context"
	"encoding/json"
	"errors"
	"sync/atomic"
	"testing"

	"github.com/ly-solutions/harnessly/internal/connectors"
	"github.com/ly-solutions/harnessly/internal/hub/hubtest"
	"github.com/ly-solutions/harnessly/internal/hub/sources"
	"github.com/ly-solutions/harnessly/internal/hubproto"
)

// HRN-1916: the hub pushes Dot's urgent message to the person's own Telegram through their connection's holder, with
// no machine of the person's own asking for it (the laptop sleeps), and only through the owner's own connection.
func TestPushSelfGoesThroughTheHolder(t *testing.T) {
	defer sources.SetSelfPushForTest("receipt-feed", "send")()
	r := newRig(t)
	r.prep = func(mc *machine) { mc.m.Caller = mc.m.NativeRead }
	ctx := context.Background()
	if _, err := r.svc.PushSelf(ctx, r.owner.ID, "до тенниса 2 часа"); !errors.Is(err, sources.ErrNoSelfPush) {
		t.Fatalf("no connection yet: %v", err)
	}
	holder := r.machine("")
	feed, _ := newFeed(t)
	raw, _ := json.Marshal(connectors.SourceSpec{Connector: "receipt-feed", Config: map[string]string{"feed": feed}})
	create := hubproto.ConnRequest{Op: hubproto.ConnOpCreateSource, Cutover: &hubproto.Cutover{Kind: "connector", Origin: "cx-push", Account: "test-push", Class: hubproto.ClassExclusive, Config: map[string]string{"connector": "receipt-feed"}, Spec: raw}}
	status, ans, e := r.connPost(holder.ag, create)
	if status != 200 || ans.Cutover == nil {
		t.Fatalf("create: %d %s", status, e)
	}
	id := ans.Cutover.Connection
	r.eventually("holder bound", func() bool {
		_ = r.svc.Tick(ctx)
		return r.binding(id).Machine == holder.ag.MachineID && holder.m.Running()[id] > 0
	})
	var sent atomic.Value
	holder.ag.Handle(hubproto.OpConnApprovedAction, func(c hubtest.Call) (any, error) {
		raw, _ := json.Marshal(c.Params)
		var got hubproto.ConnCall
		if err := json.Unmarshal(raw, &got); err != nil {
			return nil, err
		}
		return holder.m.CallApproved(ctx, got, func(ctx context.Context, b hubproto.Binding, action string, args json.RawMessage) (json.RawMessage, error) {
			res, err := holder.m.NativeAct(ctx, b, got.Chat, action, args)
			if err == nil {
				sent.Store(string(res))
			}
			return res, err
		}), nil
	})
	via, err := r.svc.PushSelf(ctx, r.owner.ID, "до тенниса 2 часа")
	if err != nil || via != id {
		t.Fatalf("push: via %q, %v", via, err)
	}
	if got, _ := sent.Load().(string); got == "" || !json.Valid([]byte(got)) {
		t.Fatalf("the holder sent nothing: %q", got)
	}
	if _, err := r.svc.PushSelf(ctx, "someone-else", "чужое"); !errors.Is(err, sources.ErrNoSelfPush) {
		t.Fatalf("another person pushed through the owner's connection: %v", err)
	}
}
