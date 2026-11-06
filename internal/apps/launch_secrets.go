package apps

import (
	"encoding/json"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"strings"

	"github.com/ly-solutions/harnessly/internal/jsonlog"
)

// SecretSource is the machine's safe as far as a launch needs it: the values of an app's secrets, by their own names.
type SecretSource interface {
	HasApp(app, name string) bool
	RevealApp(app string, names []string) (map[string]string, error)
}

// pluginDir is the folder Claude loads an app's package from in a launch. It is the package itself, unless a server of
// its .mcp.json names a secret (${secret:<name>} in headers or env): then it is a folder of this launch's own, where
// every entry of the package is a link to the real one except .mcp.json, which is written with the secrets' values in
// place (0600). The registry's package is never changed, so the value stays out of the package and a new value is
// simply read at the next launch: nothing is reinstalled. A server whose secret has no value is left out, so the chat
// starts and the app shows «ждёт секрет» in «О приложении».
func (l *Launcher) pluginDir(launchDir string, a Installed) (string, error) {
	raw, err := os.ReadFile(filepath.Join(a.Dir, ".mcp.json"))
	if err != nil || !strings.Contains(string(raw), "${secret:") {
		return a.Dir, nil
	}
	var doc map[string]any
	if err := json.Unmarshal(raw, &doc); err != nil {
		return a.Dir, nil
	}
	servers, _ := doc["mcpServers"].(map[string]any)
	pkg, _ := CachedPackage(a.Dir)
	if pkg == nil || l.Secrets == nil {
		return a.Dir, nil
	}
	for name, v := range servers {
		srv, _ := v.(map[string]any)
		decl, ok := pkg.MCP[name]
		if !ok || len(decl.Secrets()) == 0 {
			continue
		}
		names := decl.Secrets()
		// A secret the manifest does not list is no secret of the app: the server is left out, the validator says why.
		listed := true
		for _, n := range names {
			if !a.Manifest.hasSecret(n) {
				listed = false
			}
		}
		values, err := map[string]string(nil), error(nil)
		if listed {
			values, err = l.Secrets.RevealApp(a.ID, names)
		}
		if err != nil || !listed {
			if err != nil {
				jsonlog.Log("info", "apps: a server is left out of the launch: its secret has no value",
					jsonlog.F{K: "app", V: a.ID}, jsonlog.F{K: "server", V: name})
			}
			delete(servers, name)
			continue
		}
		for _, field := range []string{"headers", "env"} {
			m, _ := srv[field].(map[string]any)
			for k, val := range m {
				if s, ok := val.(string); ok {
					m[k], _ = FillSecrets(s, values)
				}
			}
		}
	}
	body, err := json.MarshalIndent(doc, "", "  ")
	if err != nil {
		return "", err
	}
	dir := filepath.Join(launchDir, "app-"+a.ID)
	if err := os.RemoveAll(dir); err != nil {
		return "", err
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return "", err
	}
	entries, err := os.ReadDir(a.Dir)
	if err != nil {
		return "", err
	}
	for _, e := range entries {
		if e.Name() == ".mcp.json" {
			continue
		}
		if err := os.Symlink(filepath.Join(a.Dir, e.Name()), filepath.Join(dir, e.Name())); err != nil && !errors.Is(err, fs.ErrExist) {
			return "", err
		}
	}
	if err := writeFileAtomic(filepath.Join(dir, ".mcp.json"), append(body, '\n')); err != nil {
		return "", err
	}
	return dir, nil
}
