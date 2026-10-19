# harnessly

The open core of a workspace where people and coding agents (Claude Code, Codex) work side by side: terminals,
conversations, documents and boards in one place, served from a cluster to the machines the agents run on.

This repository starts the core over: it carries none of the code it replaces. Parts move here one at a time.

## Machine agent

`cmd/agent` runs on every machine next to a person's runtime, one process per Unix account. It holds a single
WebSocket link to the cluster — the cluster connects to it on `/v1`, or it dials the cluster itself — and over that link
it serves:

- the transcripts Claude Code and Codex keep for the account (list, read by whole lines, change events that carry the
  appended lines);
- the runtime's state files (workspaces, layouts, settings), versioned writes from the cluster included;
- the runtime's status and sync sockets, relayed;
- tunnels: TCP connections to the runtime and the disk service on loopback, carried as binary frames, so nothing has
  to reach into the machine;
- loopback routes for the account's own CLIs and conversations (`/docs/*`, `/state/*`, `/automations/report`),
  guarded by a token in a 0600 file.

It is one static binary with no runtime dependencies.

```sh
CGO_ENABLED=0 go build -trimpath -o agent ./cmd/agent
AGENT_PORT=28052 AGENT_SECRET_FILE=/path/to/secret ./agent
```

### Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `AGENT_PORT` | — (required) | loopback port of the agent |
| `AGENT_HOST` | `127.0.0.1` | address to listen on |
| `AGENT_SECRET_FILE` | — | file with the pair's session secret; else `authSecret` from `AGENT_CONFIG` |
| `AGENT_DATA_DIR` | `~/.harnessly` | the runtime's data directory |
| `AGENT_CONFIG` | `$AGENT_DATA_DIR/config.json` | runtime config holding `authSecret` |
| `AGENT_CLUSTER_URL`, `AGENT_RUNTIME_ID` | — | with both set the agent dials the cluster itself |
| `AGENT_AUDIENCE`, `AGENT_DIAL_AUDIENCE` | `agent`, `ingest` | token audiences for each direction |
| `RUNTIME_PORT`, `FILES_PORT` | `0` | the runtime's API and the disk service on loopback; `0` — not here |
| `AGENT_RUNTIME_API` | `/api/agent` | prefix of the runtime routes the agent calls |
| `AGENT_RUNTIME_STATUS`, `AGENT_RUNTIME_SYNC` | `/api/status`, `/api/sync` | the runtime's sockets |
| `AGENT_RUNTIME_STATE_CHANGED` | `$AGENT_RUNTIME_API/state-changed` | where the runtime hears about a layout the cluster wrote |
| `AGENT_RUNTIME_COOKIE` | `session-token` | session cookie name the runtime checks |
| `AGENT_RUNTIME_CLI_HEADERS` | `x-cli-token` | headers carrying the runtime's `cli-token` |
| `AGENT_LOCAL_TOKEN_HEADER` | `x-agent-local-token` | header of the loopback routes' token |
| `AGENT_REPORT_PORT_ENV` | `AGENT_REPORT_PORT` | variable an automation conversation finds the agent's port in |
| `AGENT_EXTRA_STATE_FILES` | — | more root files of the data directory to keep in step, comma-separated |
| `AGENT_SCAN_MS` | `30000` | full transcript scan, the safety net under the file watcher |
| `AGENT_VERSION` | build version | version the agent reports |

## Runtime

`cmd/runtime` is the per-person runtime, being rewritten here a slice at a time. Today it is the gate on the
runtime's port: a slice that is on for the machine is answered by Go, everything else — HTTP, streams and WebSocket
upgrades — goes to the previous runtime on an inner port, so callers keep one port. Which slices are on is read from
`state-mode.json` in the data directory (`goSlices`, written by the machine agent), re-read every second: a slice is
switched on or off without a restart. A previous runtime that is down looks down: the gate drops the connection
instead of answering for it. 

| Variable | Meaning |
| --- | --- |
| `RUNTIME_GATE_LISTEN` | the runtime's port, e.g. `127.0.0.1:8022` |
| `RUNTIME_GATE_UPSTREAM` | the previous runtime on its inner port; empty runs the runtime standalone (below) |
| `RUNTIME_GATE_RECORD` | a file that gets every request through the gate as a JSON line, credentials left out (unset: none) |
| `RUNTIME_GATE_COUNT_SECONDS` | how often the paths still handed to the previous runtime are logged (default 600) |
| `AGENT_DATA_DIR` | the data directory holding `state-mode.json` |
| `AGENT_VERSION` | version the gate reports |
| `AGENT_CONFIG`, `AGENT_SECRET_FILE` | where the pair's secret is, to check page session cookies |
| `RUNTIME_SESSION_COOKIE` | session cookie name (`session-token`) |
| `RUNTIME_TMUX_SOCKET`, `RUNTIME_TMUX_LEGACY_SOCKET` | the runtime's tmux servers (`-L`) |
| `RUNTIME_SESSION_PREFIX`, `RUNTIME_LEGACY_SESSION_PREFIX` | tab session name prefixes; a legacy one may live on either server |
| `RUNTIME_TMUX_CONF` | the tmux.conf a new tmux server reads and is re-read after each new session (none: tmux defaults) |
| `RUNTIME_PANE_BIN_DIR` | folder put first on a new pane shell's `PATH` (pane-side wrappers) |
| `RUNTIME_AGENT_NICE` | niceness of a tmux server the runtime starts, 0–19, `0` = off (default 10) |
| `RUNTIME_TAB_META_KEY` | the layout tab field holding the platform's own metadata (launch choice, mode) |
| `RUNTIME_AGENT_TOKEN_HEADER` | header of the machine agent's loopback routes, for committing state to the cluster |
| `RUNTIME_STAND_DOMAIN`, `RUNTIME_DOCS_HOST`, `RUNTIME_PLATFORM_HOST`, `RUNTIME_DOCS_READER_PATH` | what an agent may open in its right pane: feature stands, published documents and boards, the platform's reader |
| `RUNTIME_GITLAB_HOSTS`, `RUNTIME_TASK_KEY_RE`, `RUNTIME_TASK_EXAMPLES` | GitLab servers (comma-separated) and the tracker's task keys a pane tab may show |
| `RUNTIME_TRACKER_URL`, `RUNTIME_TRACKER_HOSTS`, `RUNTIME_TRACKER_KEYS` | the issue tracker's origin, the hosts its issue links use (comma-separated) and its project keys (comma-separated; unset: the alternatives of `RUNTIME_TASK_KEY_RE` when it is the plain `^(KEY\|KEY)-…` form), by which the conversation sources tell issues apart |
| `RUNTIME_USAGE_CACHE_FILE`, `RUNTIME_USAGE_TIMEZONE`, `RUNTIME_USAGE_OWNER` | the usage report's facts file under `$AGENT_DATA_DIR/stats` (default `usage-v2.json`; the previous runtime's name to share its file), the zone name the report gives its days (default `UTC`; the days themselves follow `RUNTIME_USAGE_TZ_OFFSET_MINUTES`) and the person a session without an e-mail `sub` stands for (default `user@host`) |
| `RUNTIME_PROJECTS_ROOT` | the folder name under which the usage report names projects by their repository (unset: by folder) |
| `RUNTIME_STATS_CWD_REWRITES` | more home-relative project folder prefixes the statistics pages shorten, `prefix=to` comma-separated |
| `RUNTIME_SHARE_BASE_HEADER`, `RUNTIME_SHARE_TOKEN_HEADER`, `RUNTIME_SHARE_TOKEN_SALT`, `RUNTIME_SHARE_TOKEN_AUDIENCE`, `RUNTIME_SHARE_FILE_PREFIX` | snapshot links: the header the platform gives the links' address in, the header of the share gateway's read token, the token key's HKDF salt (keyed by the pair's secret) and audience, and the start of a downloaded file's name; with `RUNTIME_APP_NAME` (the page's brand) all set, the snapshot routes are the slice's, else the previous runtime's |
| `RUNTIME_SHARE_DROP_HOST`, `RUNTIME_PROFILE_HOMES` | links to the platform itself (this host suffix under `RUNTIME_APP_BASE_PATH`) a snapshot page drops, and the folder of per-person profiles whose homes a snapshot shortens to `~` |
| `RUNTIME_CLAUDE_LAUNCHER` | the managed Claude launcher (an absolute path) typed instead of `claude`; unset types `claude` |
| `RUNTIME_CLI_TOKEN_HEADERS` | headers carrying the runtime's `cli-token` between the gate and the previous runtime |
| `RUNTIME_OLD_INTERNAL_API` | prefix of the previous runtime's internal routes the slices call |
| `RUNTIME_WORKSPACE_DIR` | the workspace folder (home by default): a root the viewer and the «@»-context picker may open, and under which (or a workspace's folder) a tab may look up commands; when set, new conversations start there and an explicit launch folder must lie inside it (unset: a workspace's own folder, no explicit folders) |
| `RUNTIME_UPLOADS_DIR` | uploaded attachments (default `$AGENT_DATA_DIR/uploads`) |
| `RUNTIME_PROMPT_EDITOR` | the prompt editor script (full path): new Claudes get it as `VISUAL`/`EDITOR`, and a running Claude started with it takes long prompts through it (unset: no editor, long prompts go as a paste; the earlier `RUNTIME_PROMPT_EDITOR_NAME`, a name under `$AGENT_DATA_DIR/bin/`, is still read) |
| `RUNTIME_PROMPT_EDITOR_LEGACY` | older paths of that script whose `VISUAL` still counts, comma-separated |
| `RUNTIME_PROMPT_HANDOFF_DIR` | the folder the editor script takes its hand-off files from (default `$AGENT_DATA_DIR/prompt-handoff`) |
| `RUNTIME_PROMPT_HANDOFF_UNKEYED_SOCKET` | the tmux server whose panes' hand-off files carry no server name (default `RUNTIME_TMUX_LEGACY_SOCKET`) |
| `RUNTIME_PROMPT_HUMAN_EDITOR_VAR` | the variable the editor script finds the person's own editor in, set in front of every Claude launch (the earlier `RUNTIME_HUMAN_EDITOR_VAR` is still read) |
| `RUNTIME_SESSION_MEMORY_DIRS` | folders whose `<entry>/memory` hold synced copies of memory notes, comma-separated (Claude Code's `projects` is always read) |
| `RUNTIME_SECRET_CONFIG_DIRS` | home-relative folders holding credentials (`.config/<app>`), refused by the viewer like `.ssh`, comma-separated |
| `RUNTIME_PLATFORM_API` | prefix of the routes the platform's own pages call (default `/api/platform`) |
| `RUNTIME_LAUNCH_DEFAULTS_KEY` | key of the runtime config (`AGENT_CONFIG`) holding the remembered model and effort per agent CLI |
| `RUNTIME_ACCESS_HOST` | the previous runtime's `HOST`: who may call the hook and agent routes (unset: the config's `networkAccess`; `HOST` itself is still read) |
| `RUNTIME_CODEXBAR_BIN` | the codexbar binary the core polls for Claude's usage limits (unset: none) |
| `RUNTIME_PUSH_SUBJECT`, `RUNTIME_PUSH_TAG_PREFIX` | the web push VAPID subject (a reachable `https:` or `mailto:` URL) and the start of a notification's tag (`<prefix><tab id>`); the core sends no push without both |
| `RUNTIME_APP_NAME` | the app's name in the notifications the `machines` slice sends (a test push, a new release); without it, the push subject and the tag prefix those two routes stay with the previous runtime |
| `RUNTIME_MACHINE_NAME_PREFIX` | cut from the start of the host name to name the machine in its snapshot |
| `RUNTIME_RELEASE_FILE` | the release file (`{"version", "commit"}`) the snapshot and `/api/health` report (unset: none; health then says `0.0.0-development`) |
| `RUNTIME_HEALTH_APP` | the app name `/api/health` reports (default `harnessly`) |
| `RUNTIME_MANIFEST_FILE` | the installable app's manifest served at `/api/manifest` (unset: the previous runtime's) |
| `RUNTIME_RELEASE_ROOT` | where the platform is installed: the machine load counts anything run from there as the platform's |
| `RUNTIME_RESERVED_PORTS` | the platform's own ports, comma-separated, never listed in the machine load (the gate's and the previous runtime's are added) |
| `RUNTIME_USAGE_TZ_OFFSET_MINUTES` | the zone (minutes east of UTC) whose weekend the limits forecast learns the person's usual hours by (default 0) |
| `RUNTIME_AGENT_SLEEP_IDLE_MIN`, `RUNTIME_AGENT_SLEEP_PRESSURE_MIN` | minutes an idle Claude may stay before it is put to sleep (default 360) and the shorter limit under memory pressure (default 20); `0` turns a rule off |
| `HOST` | the hook route's network access rule, as the previous runtime read it (`localhost`, `tailscale`, `lan`, `all` or CIDRs, comma-separated); unset takes `networkAccess` of the runtime config (`localhost`, `tailscale` or `all`, default `all`) |
| `RUNTIME_AGENT_RESUME_RECENT_MIN` | at startup, resume conversations active this recently too (default 0, only those mid-turn); the startup resume is the core's with the `launch` slice on, the previous runtime's otherwise |
| `RUNTIME_START_ENV_PREFIX` | prefix of the variables a started conversation may be given (`<prefix>NAME='value'` before its launch line; default `HARNESS_`) |
| `RUNTIME_DATA_DIR_LABEL` | how messages name the data folder (default `~/` and its path under the home) |
| `RUNTIME_FIRST_WORKSPACE_NAME` | the workspace made when a conversation starts on a machine that has none (default `Workspace`) |
| `RUNTIME_EVAL_RUNNER`, `RUNTIME_NODE_BIN` | the eval runner script an eval run starts detached, and the Node that runs it (default `node`); no script, no eval runs (501) |
| `RUNTIME_SIDE_CHAT_CONFIG` | the machine's runtime config naming the Claude binary (`claude_binary`) and login folder (`auth_directory`) a side chat runs (unset: `claude`, the default login) |
| `RUNTIME_MCP_SERVER`, `RUNTIME_MCP_PATH`, `RUNTIME_MCP_TOKEN_ENV` | the runtime's MCP server as Codex is told about it: its name, its route (default `/api/cli/preview/mcp`, on the gate's port) and the variable the Codex launcher puts the CLI token in |
| `RUNTIME_SCRIPT_DATA_DIRS` | home-relative data folders the Codex launcher looks for, comma-separated; with it and `RUNTIME_MCP_TOKEN_ENV` the core writes a missing launcher itself |
| `CLAUDE_CONFIG_DIR`, `CODEX_HOME` | the agent CLIs' own folders, `~/.claude` and `~/.codex` by default |

### Standalone

With `RUNTIME_GATE_UPSTREAM` empty there is no previous runtime: every slice is on whatever `state-mode.json` says (no
shadow runs), and a request no route takes gets the previous runtime's answer to a route it did not have (404
`{"error":"Not found"}`), or 503 `{"error":"Service unavailable"}` for one of its routes not answered here (or not yet:
the core still starting), as a machine that is down; `/api/health` reports this process. What the previous runtime did
on start and stop is then the gate's, byte for byte, one writer per file: it takes the single-instance lock (and gives up
while a runtime answering on the lock's port holds it), makes the config and the pair's secret when missing, keeps or
makes the `cli-token`, writes the `port` file, the hook, status line and Codex hook scripts, the `--settings` and MCP
files, the prompt editor and the Codex launcher, re-reads the tmux config, writes each workspace's agent prompts, and
cleans up old uploads and the status line figures of gone conversations; at stop the port file and the lock go. What
the core told the previous runtime (the workspace prompts, a corrected tab state) it then does itself, and it carries a
change of the person's Claude plugins into idle Claude tabs.

| Variable | Meaning |
| --- | --- |
| `RUNTIME_LOCK_FILE` | the single-instance lock, a path or a name in the data directory (default `runtime.lock`) |
| `RUNTIME_MCP_ALLOW` | the permissions the hook settings grant, comma-separated (default `mcp__$RUNTIME_MCP_SERVER`) |
| `RUNTIME_PROMPT_EDITOR_TITLE` | the name the prompt editor script's comment gives it |
| `RUNTIME_WORKSPACE_PROMPTS_FILE` | the agents' per-workspace prompts, `{"claude": …, "codex": …}` with `{{workspaceId}}` (default the release's `runtime-static/workspace-prompts.json`; none: no prompts) |
| `RUNTIME_CODEX_LAUNCHER_FILE` | the Codex launcher script as the platform ships it (default the release's `runtime-static/codex-launcher.js`; none: a neutral one) |
| `RUNTIME_TELEMETRY_URL`, `RUNTIME_TELEMETRY_KEY` | a PostHog-compatible batch endpoint and project key a released runtime reports corrected tab states to (unset: logged only) |
| `RUNTIME_TELEMETRY_PROPERTIES`, `RUNTIME_TELEMETRY_ANONYMOUS_ID`, `RUNTIME_TELEMETRY_MISMATCH_EVENT` | the properties every event starts with (a JSON object), who the events are about without an owner e-mail (default `runtime`), the event's name (default `platform_status_mismatch`) |
| `RUNTIME_PLUGIN_RELOAD_MARK` | the plugin reconciler's mark file (`{"plugins": ms, "skills": ms}`); unset: no reloads |

`machines` — what the runtime says about its machine, read from files, `/proc` and tmux, with the core on or off: the
machine snapshot the machine agent polls (`$RUNTIME_PLATFORM_API/machines`: load, memory, uptime, the provider limits of
`rate-limits.json` with a forecast per window from `limits-history.jsonl` and the person's spend in the agents'
transcripts, features, release), the machine load panel (`$RUNTIME_PLATFORM_API/machine/load`: CPU, memory, swap-in,
disk and the heaviest processes of the user with their kind; one scan per two seconds, a result up to ten seconds old
answered at once), `/api/health` (only while the previous runtime is up, so a runtime that is down still looks down),
`/api/manifest`, and the web push subscription routes (`/api/push/vapid-key`, `subscribe`, `register-session`,
`diagnostic`, `viewport`, `test`) and the release notice, through the one sender and subscription store the core
sends with. `/api/push/visibility` stays with the core. Its GETs run as `machines-shadow` first.

Slices so far: `terminal` — the terminal socket (`/api/terminal?session=`): a pty running `tmux attach`, the same
binary protocol the page speaks. What it touches in the previous runtime (the prompt dispatch claim, the Enter clock,
the folder of a vanished session) goes through that runtime's internal routes, and the previous runtime's pane capture
asks the gate (`/internal/terminal/*`) to pause and resize a terminal. `fsread` — read-only answers (GET only) about
this machine and its files: peers, a tab's working folder, the editor's listing and file, both sides of a changed file,
the viewer (`file-preview`, downloads and video ranges), the «@»-context picker, a cited memory note and uploaded
attachments, with the previous runtime's ETags and 304s. A slice can run as `<slice>-shadow` first: the previous runtime
answers and the Go answer is compared next to it (JSON as data; files by status, headers and bytes).

`fsread` — read-only answers from the machine itself (GET only): the agents in a tab (`/api/check-agent` — is Claude
Code or Codex running in the tab's pane, which conversation, can it be resumed), the conversations of a folder
(`/api/timeline/sessions` from Claude Code's transcripts, `/api/codex/sessions` from Codex's), a folder chosen for a
workspace (`/api/workspace/validate`), the tools on the machine (`/api/preflight/runtime`: tmux, git, Claude Code,
Codex as the person's login shell finds them), live peers and a tab's working folder. They read `~/.claude` and
`~/.codex` of `HOME`; Codex keeps sessions in local-day folders, so the gate needs the time zone the previous runtime
had; the preflight builds the login shell's environment from the gate's own (`HOME`, `USER`, `SHELL`, `PATH`, `LANG`,
`LC_*`, `KUBECONFIG`, `TELEPORT_*` and the like), so the gate should start with the environment the previous runtime
started with.

A read-only route can run in the shadow first: with `<slice>-shadow` on, the previous runtime still answers, the Go
answer is computed next to it and every difference is logged ("shadow answer differs"), with the counts in the
periodic log ("shadow answers compared").

`fsread` — read-only answers from the machine's files: the peers, a tab's working folder, the slash commands and skills
of Claude Code or Codex for a folder (built-ins, quick prompts, project, user and plugin commands; cached for a minute
and until a scanned folder changes, with an ETag), and the models and efforts each CLI can be started with. A JSON route
can run in the shadow first (`<slice>-shadow`): the previous runtime answers, the Go answer is compared and the
differences are logged.

`launch` — starting and resuming agents, inside the running core: the conversation list and a new conversation
(`<platform>/conversations`, the list also as `launch-shadow`), automation runs, document comments and the tab a
publishing pane belongs to (`docs/deliver`, `docs/resolve-pane`), eval runs, side chats (a never-saved fork of a tab's
Claude session, streamed), the Codex lines (`/api/codex/launch-args`, `launch-command`), an agent tab of the CLI, and
the resume of the working agents at startup and after a tmux reset. With the slice off they are the previous runtime's.

`transcripts` — answers computed from the agents' conversation files, with the core on or off: the links (documents,
boards, merge requests, tracker issues, the rest of the web) and work paths of a whole conversation
(`$RUNTIME_PLATFORM_API/sources`, indexed per file and read on only as far as the file grew) and its message counts
(`/api/timeline/message-counts`, counted on from where the last read stopped), this runtime's usage report
(`$RUNTIME_PLATFORM_API/stats`, per-file facts kept in a cache file the previous runtime shares) and the statistics pages
(`/api/stats/*`: overview, projects, sessions, aggregated, uptime, facets, prompt history, the daily reports, a report
written by `claude -p` or `codex exec`), and conversation snapshots with their read-only links
(`$RUNTIME_PLATFORM_API/snapshots`, `snapshots/<id>/download|preview`, `shares`, `shares/<id>`, and `share-read/<id>`
for the share gateway, checked by its token alone). A snapshot is taken from a tab of the layouts, so only while the
core runs. Its GETs run as `transcripts-shadow` first, except the read of a published link, which counts a view.

Every ten minutes the gate logs each path still handed to the previous runtime with its count and the average and
longest time it took, the gate's own hop included.

### Checking an agent

`cmd/agentprobe` talks to an agent the way the cluster does: `-mode compat` prints every answer of a fixed script so
two agents can be diffed, `-mode bench` measures listing, reading and event latency, and `-mode runtime` / `-mode
ingest` stand in for the runtime and the cluster.

## License

Apache License 2.0, see [LICENSE](LICENSE).
