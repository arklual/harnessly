// Command runtime is the per-person runtime on a machine. For now it is the front on the runtime's port: what the Go
// runtime does already it answers, the rest goes to the old runtime on an inner port.
package main

import (
	"context"
	"errors"
	"net"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"harnessly/internal/agent"
	"harnessly/internal/front"
)

func main() {
	cfg, err := front.LoadConfig()
	if err != nil {
		agent.Log("error", "runtime failed to start", agent.F{K: "error", V: err.Error()})
		os.Exit(1)
	}
	f, err := front.New(cfg)
	if err != nil {
		agent.Log("error", "runtime failed to start", agent.F{K: "error", V: err.Error()})
		os.Exit(1)
	}
	ln, err := net.Listen("tcp", cfg.Listen)
	if err != nil {
		agent.Log("error", "runtime failed to start", agent.F{K: "error", V: err.Error()})
		os.Exit(1)
	}
	srv := &http.Server{Handler: f, ReadHeaderTimeout: 10 * time.Second}
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGTERM, syscall.SIGINT)
	defer stop()
	go func() {
		t := time.NewTicker(cfg.CountEvery)
		defer t.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-t.C:
				f.LogCounts()
			}
		}
	}()
	agent.Log("info", "runtime front listening", agent.F{K: "listen", V: cfg.Listen}, agent.F{K: "upstream", V: cfg.Upstream}, agent.F{K: "version", V: cfg.Version})
	errc := make(chan error, 1)
	go func() { errc <- srv.Serve(ln) }()
	select {
	case err := <-errc:
		if !errors.Is(err, http.ErrServerClosed) {
			agent.Log("error", "runtime front stopped", agent.F{K: "error", V: err.Error()})
			os.Exit(1)
		}
	case <-ctx.Done():
		agent.Log("info", "shutting down")
		f.LogCounts()
		shutdown, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		_ = srv.Shutdown(shutdown)
	}
}
