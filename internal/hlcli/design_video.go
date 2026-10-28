package hlcli

// The video commands (WP5 builds them, TCK-3231): `design video get|scene|frame|check|render|comments`, through the
// runtime's /api/cli/design/video routes.

func (c *cli) designVideo(args []string) error {
	return usageErr("design video is not built yet")
}
