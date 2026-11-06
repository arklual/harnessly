package main

import (
	"context"
	"fmt"
	"io"
	"time"

	"github.com/ly-solutions/harnessly/internal/hub/config"
	"github.com/ly-solutions/harnessly/internal/hub/ext"
)

// runDoctor is `hub doctor`: it reads the configuration like the hub does and asks what the hub depends on whether it is
// well. For now that is the extension adapters (docs/hub/extensions.md); more checks join as they appear. It exits 0 when
// everything it checked is fine, 1 when something is not, 2 when the configuration cannot be read.
func runDoctor(ctx context.Context, args []string, lookup func(string) (string, bool), stdout, stderr io.Writer) int {
	if len(args) > 0 {
		fmt.Fprintf(stderr, "hub doctor takes no arguments, got %q\n", args[0])
		return 2
	}
	cfg, err := config.Load(lookup)
	if err != nil {
		fmt.Fprintln(stderr, err)
		return 2
	}
	fmt.Fprintln(stdout, "configuration  ok")
	if !cfg.Extensions.On {
		fmt.Fprintln(stdout, "extensions     off (HUB_EXTENSIONS=on registers the adapters of HUB_EXTENSIONS_FILE)")
		return 0
	}
	specs, err := ext.LoadSpecs(cfg.Extensions.File)
	if err != nil {
		fmt.Fprintln(stderr, err)
		return 2
	}
	reg, err := ext.NewRegistry(specs, ext.Config{Attempts: 1, Timeout: 5 * time.Second})
	if err != nil {
		fmt.Fprintln(stderr, err)
		return 2
	}
	reg.Check(ctx)
	sts := reg.Statuses()
	fmt.Fprintf(stdout, "extensions     %d registered\n", len(sts))
	fmt.Fprint(stdout, ext.Summary(sts))
	for _, s := range sts {
		if s.Health != ext.HealthOK {
			return 1
		}
	}
	return 0
}
