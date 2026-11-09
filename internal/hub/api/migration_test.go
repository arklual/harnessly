package api_test

import (
	"context"
	"net/http"
	"strings"
	"testing"

	"github.com/ly-solutions/harnessly/internal/hub/hubtest"
	"github.com/ly-solutions/harnessly/internal/hubproto"
	"github.com/ly-solutions/harnessly/internal/storelink"
)

// HRN-883: a machine reports the move of its data with its store session; the person who may open it sees how far it
// is and asks to retry; nobody else sees it.
func TestTheJournalOfAMachinesMove(t *testing.T) {
	s := hubtest.New(t)
	var doc struct {
		Capabilities []struct{ ID, Status string } `json:"capabilities"`
	}
	s.Browser().Do("GET", "/api/capabilities", nil).JSON(&doc)
	on := false
	for _, c := range doc.Capabilities {
		on = on || c.ID == hubproto.MigrationCapability && c.Status == "on"
	}
	if !on {
		t.Fatalf("the journal is not among the capabilities: %+v", doc)
	}

	owner := s.SignIn("owner@example.com")
	space, _ := owner.NewSpace("Acme")
	a := owner.Machine(space, nil)
	if r := s.Browser().Do("POST", hubproto.MigrationPath+"/report", map[string]any{}); r.Code != http.StatusUnauthorized {
		t.Fatalf("a report without a session: %s", r)
	}
	sess, err := storelink.RequestSession(context.Background(), http.DefaultClient,
		storelink.Machine{ID: a.MachineID, DialURL: dialURL(s), Key: a.Priv}, s.Clock.Now())
	if err != nil {
		t.Fatal(err)
	}
	bearer := "Bearer " + sess.Token
	sha := strings.Repeat("ab", 32)
	rep := hubproto.MigrationReport{Migration: "0001-data-to-hub", Version: "0.17.0", Total: 2, Objects: []hubproto.MigrationObject{
		{Kind: "uploads", Object: "up_1", Sha256: sha, Size: 3, Mime: "image/png", Name: "a.png", State: hubproto.MigrationVerified},
		{Kind: "files", Object: strings.Repeat("cd", 32), State: hubproto.MigrationFailed, Code: "MIG-READ", Error: "permission denied"},
	}}
	if r := s.Browser().Do("POST", hubproto.MigrationPath+"/report", rep, "Authorization", bearer); r.Code != 200 {
		t.Fatalf("report: %s", r)
	}

	var st hubproto.MigrationStatus
	must(t, owner.Do("GET", "/api/machines/"+a.MachineID+"/migration", nil)).JSON(&st)
	if st.Total != 2 || st.Verified != 1 || st.Failed != 1 || len(st.Failures) != 1 || st.Failures[0].Code != "MIG-READ" {
		t.Fatalf("status = %+v", st)
	}
	if r := s.SignIn("eve@example.com").Do("GET", "/api/machines/"+a.MachineID+"/migration", nil); r.Code == 200 {
		t.Fatalf("a stranger read the journal: %s", r)
	}

	// The upload the machine moved is its person's in the hub, as one the page put there.
	var refs int
	if err := s.DB.S().Q().QueryRow(context.Background(), `SELECT COUNT(*) FROM upload_refs WHERE machine_id = ? AND upload_id = 'up_1' AND sha256 = ?`,
		a.MachineID, sha).Scan(&refs); err != nil || refs != 1 {
		t.Fatalf("upload ref = %d, %v", refs, err)
	}

	must(t, owner.Do("POST", "/api/machines/"+a.MachineID+"/migration/retry", map[string]any{}))
	var ans hubproto.MigrationAnswer
	rep.Objects = nil
	must(t, s.Browser().Do("POST", hubproto.MigrationPath+"/report", rep, "Authorization", bearer)).JSON(&ans)
	if len(ans.Retry) != 1 || ans.Retry[0].Kind != "files" {
		t.Fatalf("answer = %+v, want the failed file to retry", ans)
	}
	var own hubproto.MigrationStatus
	must(t, s.Browser().Do("GET", hubproto.MigrationPath+"/status", nil, "Authorization", bearer)).JSON(&own)
	if own.Retrying != 1 || own.Doc != "docs/migrations/0001-data-to-hub.md" {
		t.Fatalf("own status = %+v", own)
	}
}

// A hub with the store off keeps no journal: the routes are not there and the capability is off.
func TestNoJournalWithTheStoreOff(t *testing.T) {
	s := hubtest.New(t, hubtest.Env("HUB_STORE", "off"))
	if s.Hub.Migration != nil {
		t.Fatal("a journal with HUB_STORE=off")
	}
	if r := s.Browser().Do("POST", hubproto.MigrationPath+"/report", map[string]any{}); r.Code != http.StatusNotFound {
		t.Fatalf("the report route: %s", r)
	}
}

func must(t *testing.T, r hubtest.Resp) hubtest.Resp {
	t.Helper()
	if r.Code != http.StatusOK {
		t.Fatalf("%d %s", r.Code, r.Body)
	}
	return r
}
