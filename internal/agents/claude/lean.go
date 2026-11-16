package claude

import (
	"encoding/json"
	"os"
	"path/filepath"
	"sort"
	"strings"
)

// LeanSettings writes, next to a settings file, a copy of it for a lean start (rewritten only when its content changes)
// and gives its path. A delegated chat gets a whole task and needs neither the person's memory index nor every plugin
// they keep for their own chats: a start in the person's profile measured 63 thousand tokens of context, 23 of them the
// memory index (11) and plugins that only bring MCP servers and skills (12) (HRN-1524). The copy turns Claude Code's
// auto memory off and the person's plugins that have no hooks and no language servers: a plugin with hooks may guard
// what the agent does (a push, a release), so it stays, as do the plugins of the platform itself (--plugin-dir).
func LeanSettings(settingsPath, claudeDir string) (string, error) {
	raw, err := os.ReadFile(settingsPath)
	if err != nil {
		return "", err
	}
	var settings map[string]any
	if err := json.Unmarshal(raw, &settings); err != nil {
		return "", err
	}
	settings["autoMemoryEnabled"] = false
	if off := quietPlugins(claudeDir); len(off) > 0 {
		plugins, _ := settings["enabledPlugins"].(map[string]any)
		if plugins == nil {
			plugins = map[string]any{}
		}
		for _, name := range off {
			if _, set := plugins[name]; !set {
				plugins[name] = false
			}
		}
		settings["enabledPlugins"] = plugins
	}
	body, err := json.MarshalIndent(settings, "", "  ")
	if err != nil {
		return "", err
	}
	target := strings.TrimSuffix(settingsPath, ".json") + ".lean.json"
	if have, err := os.ReadFile(target); err == nil && string(have) == string(body) {
		return target, nil
	}
	tmp := target + ".tmp"
	if err := os.WriteFile(tmp, body, 0o600); err != nil {
		return "", err
	}
	if err := os.Rename(tmp, target); err != nil {
		_ = os.Remove(tmp)
		return "", err
	}
	return target, nil
}

// quietPlugins are the plugins the person turned on in their settings that bring neither hooks nor language servers:
// only MCP servers, skills, commands or agents, which a delegated chat does without. A plugin whose folder cannot be
// found or read is kept.
func quietPlugins(claudeDir string) []string {
	if claudeDir == "" {
		return nil
	}
	var user struct {
		EnabledPlugins map[string]any `json:"enabledPlugins"`
	}
	if raw, err := os.ReadFile(filepath.Join(claudeDir, "settings.json")); err != nil || json.Unmarshal(raw, &user) != nil {
		return nil
	}
	var installed struct {
		Plugins map[string][]struct {
			InstallPath string `json:"installPath"`
		} `json:"plugins"`
	}
	if raw, err := os.ReadFile(filepath.Join(claudeDir, "plugins", "installed_plugins.json")); err != nil || json.Unmarshal(raw, &installed) != nil {
		return nil
	}
	var known map[string]struct {
		InstallLocation string `json:"installLocation"`
	}
	if raw, err := os.ReadFile(filepath.Join(claudeDir, "plugins", "known_marketplaces.json")); err == nil {
		_ = json.Unmarshal(raw, &known)
	}
	entries := map[string]map[string]map[string]json.RawMessage{} // marketplace → plugin → its entry
	var out []string
	for name, on := range user.EnabledPlugins {
		if on != true {
			continue
		}
		at := installed.Plugins[name]
		if len(at) == 0 || at[0].InstallPath == "" {
			continue
		}
		// A marketplace may declare a plugin's hooks or language servers in its own entry (strict: false).
		plugin, market, _ := strings.Cut(name, "@")
		if _, ok := entries[market]; !ok {
			entries[market] = marketEntries(known[market].InstallLocation)
		}
		entry, listed := entries[market][plugin]
		_, hooks := entry["hooks"]
		_, lsp := entry["lspServers"]
		if listed && (hooks || lsp) {
			continue
		}
		if quiet(at[0].InstallPath) {
			out = append(out, name)
		}
	}
	sort.Strings(out)
	return out
}

// marketEntries are the plugin entries of a marketplace's folder by name; none when it cannot be read.
func marketEntries(dir string) map[string]map[string]json.RawMessage {
	out := map[string]map[string]json.RawMessage{}
	if dir == "" {
		return out
	}
	raw, err := os.ReadFile(filepath.Join(dir, ".claude-plugin", "marketplace.json"))
	if err != nil {
		return out
	}
	var m struct {
		Plugins []map[string]json.RawMessage `json:"plugins"`
	}
	if json.Unmarshal(raw, &m) != nil {
		return out
	}
	for _, p := range m.Plugins {
		var name string
		if json.Unmarshal(p["name"], &name) == nil && name != "" {
			out[name] = p
		}
	}
	return out
}

// quiet tells a plugin folder without hooks and language servers; false when it cannot tell.
func quiet(dir string) bool {
	if _, err := os.Stat(dir); err != nil {
		return false
	}
	for _, f := range []string{filepath.Join("hooks", "hooks.json"), ".lsp.json"} {
		if _, err := os.Stat(filepath.Join(dir, f)); err == nil {
			return false
		}
	}
	raw, err := os.ReadFile(filepath.Join(dir, ".claude-plugin", "plugin.json"))
	if os.IsNotExist(err) {
		return true // no manifest: nothing declared beyond the folders looked at
	}
	if err != nil {
		return false
	}
	var manifest map[string]json.RawMessage
	if json.Unmarshal(raw, &manifest) != nil {
		return false
	}
	_, hooks := manifest["hooks"]
	_, lsp := manifest["lspServers"]
	return !hooks && !lsp
}
