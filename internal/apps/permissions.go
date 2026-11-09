package apps

import (
	"os"
	"sync/atomic"
)

// The apps' permissions as a whole can be switched off (HRN-1022): an installed app works, with no consent screen, no
// grant and no refusal for a right the manifest does not list, no tool rules of the apps for the agent (app-guard) and
// no wall a deployment requires (RequireWall). The code of the permissions stays: on brings back everything as it was.
//
// It is off by default while the concept is being redone: the owner accepted the risk on 09.11.2026 (few people use
// apps, and the permissions kept installed apps from working). RUNTIME_APPS_PERMISSIONS=on turns them on.

// PermissionsEnv is the deployment's switch: "on" turns the apps' permissions on; anything else leaves them off.
const PermissionsEnv = "RUNTIME_APPS_PERMISSIONS"

var permissionsOn atomic.Bool

// SetPermissions turns the apps' permissions on or off for this process (the runtime reads PermissionsEnv at start;
// tests of the refusals turn them on).
func SetPermissions(on bool) { permissionsOn.Store(on) }

// PermissionsOn says whether the apps' permissions are on.
func PermissionsOn() bool { return permissionsOn.Load() }

// PermissionsFromEnv sets the switch from PermissionsEnv.
func PermissionsFromEnv() { SetPermissions(os.Getenv(PermissionsEnv) == "on") }

// Holds says whether the app may use a right: with the permissions off, every right; on, the ones its manifest lists.
func (m *Manifest) Holds(permission string) bool { return !PermissionsOn() || m.Allows(permission) }
