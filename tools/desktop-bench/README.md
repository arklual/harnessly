# Desktop bench (HRN-1897)

Our own numbers for the desktop decision: the Tauri shell (`native/`, WKWebView) against the Electron one
(`desktop/`) on Apple Silicon, and a prototype of the agent's Chromium helper (CEF) driven by the runtime's
`chrome_*` tools.

There is no Mac in the team's machines, so the bench runs on GitHub's macOS runner (Apple M1, public repo, free):
push a `bench/…` branch of the public tree with `desktop-bench.yml` copied to `.github/workflows/`; the table lands
in the run's summary and `bench-out/` in its artifact.

| File | What |
| --- | --- |
| `run-mac.sh` | the whole bench: a local runtime with the fake agent, the shells without a chat and with one, the CEF prototype |
| `bench.py` | launches an app N times: window on screen, first request, first `/api/`, phys_footprint and RSS of all its processes (WKWebView's `com.apple.WebKit.*` services counted); `report` makes the table |
| `seed.mjs` | signs the runtime in and opens a chat with Playwright |
| `authproxy/` | the shells' way in: adds the session cookie, logs each request's time |
| `cdphost/` | the runtime's own `chrome_*` tools over MCP on a browser it does not own (the helper's CDP endpoint) |
| `mcp_chrome.py`, `click-page.html` | open → snapshot → click → wait → evaluate through MCP |

Locally (Linux) the prototype path runs as is: start any Chromium with `--remote-debugging-port=9222`, then
`go run ./tools/desktop-bench/cdphost` and `python3 tools/desktop-bench/mcp_chrome.py --mcp http://127.0.0.1:9300/mcp --page <url>`.

`cdphost` exists because the runtime's MCP route only answers a process in a chat's tmux pane, and it finds that
process through `/proc` (`internal/proc/ports.go`): on macOS that check cannot succeed, so the `chrome_*` tools of a
runtime on a Mac need another way to tell which chat calls before the helper ships (stage 4).

The runner's screen is 1024x768 by default; the workflow switches it to the tallest mode (`displayplacer`), otherwise
the agent's fixed 1280x800 window does not fit and `chrome_open` refuses. `BENCH_CEF_ARGS` adds flags to cefclient.
