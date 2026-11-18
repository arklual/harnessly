package main

import (
	"net/http"

	"github.com/ly-solutions/harnessly/internal/builders"
	"github.com/ly-solutions/harnessly/internal/design"
	"github.com/ly-solutions/harnessly/internal/files"
	"github.com/ly-solutions/harnessly/internal/gate"
)

// A 3D scene's routes (slice "design", HRN-1679): a project of the kind "scene3d" — a folder with meta/scene3d.json over
// a blender-lab project — with its model, pins, draft frames and the agent's CLI. The deck's comment routes keep working.

func init() {
	routeGroups = append(routeGroups, designScene3DRoutes)
	bodyRouteGroups = append(bodyRouteGroups, designScene3DBodyRoutes)
}

func scene3dPath(p string) string    { return platformAPI + "/design/scene3d" + p }
func scene3dCLIPath(p string) string { return "/api/cli/design/scene3d" + p }

func designScene3DRoutes(d deps) []gate.JSONRoute {
	a := designAPI(d)
	// Renders go to the hub's pool of builders when there is one, else to this machine's own slots (HRN-1683).
	design.SetScene3DBuilders(func() *builders.Client { return builderClient(d) })
	return []gate.JSONRoute{
		designRoute(scene3dPath(""), a.Scene3D),
		designRoute(scene3dPath("/build"), a.Scene3DBuild),
		designRoute(scene3dPath("/frame"), a.Scene3DFrame),
		designRoute(scene3dPath("/comments"), a.Scene3DComments),
		designRoute(scene3dPath("/view"), a.Scene3DView),
		designRoute(scene3dPath("/clip"), a.Scene3DClip),
		designRoute(scene3dPath("/final"), a.Scene3DFinal),
		designRoute(scene3dPath("/to-video"), a.Scene3DToVideo),
		designRoute(scene3dCLIPath(""), a.CLIScene3D),
		designRoute(scene3dCLIPath("/add"), a.CLIScene3DAdd),
		designRoute(scene3dCLIPath("/frame"), a.CLIScene3DFrame),
	}
}

func designScene3DBodyRoutes(d deps) []gate.BodyRoute {
	a := designAPI(d)
	at := func(p string) func(*http.Request) bool {
		return func(r *http.Request) bool { return files.RouteIs(r, scene3dPath(p)) }
	}
	return []gate.BodyRoute{
		{Slice: "design", Match: at("/model"), Serve: a.Scene3DModel},
		{Slice: "design", Match: at("/frame-image"), Serve: a.Scene3DFrameImage},
		{Slice: "design", Match: at("/shot"), Serve: a.Scene3DShot},
		{Slice: "design", Match: at("/fix"), Serve: a.Scene3DFixImage},
		{Slice: "design", Match: at("/clip-file"), Serve: a.Scene3DClipFile},
	}
}
