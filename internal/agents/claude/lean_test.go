package claude

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/ly-solutions/harnessly/internal/agents"
)

// HRN-1524: a lean start drops the memory index and the person's plugins that bring no hooks and no language servers.
func TestLeanSettings(t *testing.T) {
	dir := t.TempDir()
	claudeDir := filepath.Join(dir, ".claude")
	plugin := func(name string, files map[string]string) string {
		p := filepath.Join(dir, "plugins", name)
		for f, body := range files {
			if err := os.MkdirAll(filepath.Dir(filepath.Join(p, f)), 0o700); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(filepath.Join(p, f), []byte(body), 0o600); err != nil {
				t.Fatal(err)
			}
		}
		return p
	}
	write := func(path string, v any) {
		raw, _ := json.Marshal(v)
		if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, raw, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	at := func(p string) []map[string]string { return []map[string]string{{"installPath": p}} }
	write(filepath.Join(claudeDir, "settings.json"), map[string]any{"enabledPlugins": map[string]any{
		"tools@m": true, "mlsp@m": true, "guard@m": true, "lsp@m": true, "manifest-hooks@m": true, "off@m": false, "gone@m": true}})
	write(filepath.Join(claudeDir, "plugins", "installed_plugins.json"), map[string]any{"plugins": map[string]any{
		"tools@m":          at(plugin("tools", map[string]string{".mcp.json": "{}", "skills/a/SKILL.md": "x"})),
		"guard@m":          at(plugin("guard", map[string]string{"hooks/hooks.json": "{}"})),
		"lsp@m":            at(plugin("lsp", map[string]string{".lsp.json": "{}"})),
		"manifest-hooks@m": at(plugin("mh", map[string]string{".claude-plugin/plugin.json": `{"name":"mh","hooks":"./h.json"}`})),
		"off@m":            at(plugin("off", map[string]string{".mcp.json": "{}"})),
		"gone@m":           at(filepath.Join(dir, "plugins", "nowhere")),
		"mlsp@m":           at(plugin("mlsp", map[string]string{"README.md": "x"})),
	}})
	write(filepath.Join(claudeDir, "plugins", "known_marketplaces.json"), map[string]any{"m": map[string]any{"installLocation": filepath.Join(dir, "market")}})
	write(filepath.Join(dir, "market", ".claude-plugin", "marketplace.json"), map[string]any{"plugins": []any{
		map[string]any{"name": "mlsp", "lspServers": map[string]any{}}, map[string]any{"name": "tools"}}})
	base := filepath.Join(dir, "hooks.json")
	write(base, map[string]any{"hooks": map[string]any{"Stop": []any{}}, "enabledPlugins": map[string]any{"tools@m": true}})

	path, err := LeanSettings(base, claudeDir)
	if err != nil {
		t.Fatal(err)
	}
	var got map[string]any
	raw, _ := os.ReadFile(path)
	if err := json.Unmarshal(raw, &got); err != nil {
		t.Fatal(err)
	}
	if got["autoMemoryEnabled"] != false || got["hooks"] == nil {
		t.Fatalf("settings: %v", got)
	}
	plugins := got["enabledPlugins"].(map[string]any)
	// The launch's own choice stays; only quiet plugins the person turned on go off.
	if plugins["tools@m"] != true || len(plugins) != 1 {
		t.Fatalf("plugins: %v", plugins)
	}
	if err := os.Remove(filepath.Join(dir, "hooks.json")); err != nil {
		t.Fatal(err)
	}
	write(base, map[string]any{})
	path, _ = LeanSettings(base, claudeDir)
	raw, _ = os.ReadFile(path)
	if !strings.Contains(string(raw), `"tools@m": false`) || strings.Contains(string(raw), "guard@m") || strings.Contains(string(raw), "mlsp@m") || strings.Contains(string(raw), "lsp@m") ||
		strings.Contains(string(raw), "manifest-hooks@m") || strings.Contains(string(raw), "gone@m") || strings.Contains(string(raw), "off@m") {
		t.Fatalf("lean settings: %s", raw)
	}

	// A lean launch reads the copy.
	c := LaunchConfig{HooksPath: base, MCPConfigPath: "/m.json", ClaudeDir: claudeDir}
	flags, err := c.Flags("ws", &agents.Launch{Lean: true}, nil)
	if err != nil || !strings.Contains(flags, "hooks.lean.json") {
		t.Fatalf("flags: %s %v", flags, err)
	}
	if flags, _ := c.Flags("ws", &agents.Launch{}, nil); strings.Contains(flags, "lean") {
		t.Fatalf("not lean: %s", flags)
	}
}
