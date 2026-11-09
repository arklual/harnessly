package appsview

import (
	"os"
	"testing"

	"github.com/ly-solutions/harnessly/internal/apps"
)

// The tests hold the apps' permissions as they are when on (HRN-1022): a member's call needs the app's right.
func TestMain(m *testing.M) {
	apps.SetPermissions(true)
	os.Exit(m.Run())
}
