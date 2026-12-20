package devices

import (
	"slices"
	"testing"

	"github.com/ly-solutions/harnessly/internal/hub/store"
	"github.com/ly-solutions/harnessly/internal/hubproto"
)

// A Harnessly Desktop device that granted only the screen lists and calls the Freefall tools, but not the Mac agent's
// low-level computer_* tools, which also need apps and the clipboard.
func TestScreenOnlyGrantReachesFreefallTools(t *testing.T) {
	g := hubproto.DeviceGrants{Screen: true}
	dev := store.Device{MCPTools: `["computer_observe","computer_snapshot","computer_task","computer_task_status","computer_stop"]`}

	if !allowedMCPTool(g, "computer_task") {
		t.Fatal("computer_task must be allowed with the screen right alone")
	}
	if allowedMCPTool(g, "computer_snapshot") {
		t.Fatal("computer_snapshot must still need apps and clipboard")
	}

	got := effectiveTools(dev, g)
	want := []string{"computer_observe", "computer_task", "computer_task_status", "computer_stop"}
	if !slices.Equal(got, want) {
		t.Fatalf("effectiveTools = %v, want %v", got, want)
	}
}

// The Mac agent's tools keep the full screen+apps+clipboard rule.
func TestMacScreenToolsKeepFullRule(t *testing.T) {
	g := hubproto.DeviceGrants{Screen: true, Apps: true, Clipboard: true}
	if !allowedMCPTool(g, "computer_snapshot") {
		t.Fatal("computer_snapshot must be allowed with screen, apps and clipboard")
	}
	if allowedMCPTool(hubproto.DeviceGrants{Screen: true, Apps: true}, "computer_snapshot") {
		t.Fatal("computer_snapshot must be refused without the clipboard right")
	}
}
