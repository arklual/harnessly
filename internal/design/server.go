package design

type server struct{}

// EnsureServer starts the library server on first use and returns its port.
func (l *Library) EnsureServer() (int, error) { return 0, nil }
