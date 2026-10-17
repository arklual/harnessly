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

### Checking an agent

`cmd/agentprobe` talks to an agent the way the cluster does: `-mode compat` prints every answer of a fixed script so
two agents can be diffed, `-mode bench` measures listing, reading and event latency, and `-mode runtime` / `-mode
ingest` stand in for the runtime and the cluster.

## License

Apache License 2.0, see [LICENSE](LICENSE).
