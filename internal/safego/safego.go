// Package safego starts background goroutines that do not take the process down: a panic in one is recovered and
// written to the journal with the name of the task and the stack.
package safego

import (
	"log/slog"
	"runtime/debug"
)

// Go runs fn in a new goroutine. A panic in fn ends that goroutine only.
func Go(name string, fn func()) {
	go Run(name, fn)
}

// Run calls fn in the calling goroutine and returns normally even when fn panics.
func Run(name string, fn func()) {
	defer func() {
		if r := recover(); r != nil {
			slog.Error("background task panicked", "task", name, "panic", r, "stack", string(debug.Stack()))
		}
	}()
	fn()
}
