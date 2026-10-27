# Hub: who builds what (TCK-3182)

Four builders work in parallel from [api.md](api.md) and [architecture.md](architecture.md). Each owns a set of files;
nobody edits a file another owns. A change to the contract goes through the orchestrator, who edits `docs/hub/api.md`
and tells everyone. Commits: Conventional Commits ending in `(TCK-3182)`, for example
`feat(hub): email code sign-in (TCK-3182)`. Nobody pushes or merges; the orchestrator does.

The bar is deployable tomorrow: everything listed works end to end or is visibly absent (disabled card, hidden
button). No endpoint answers "ok" without doing the work, no screen fakes progress with timers.

## Ownership

| Builder | Worktree, branch | Owns (and only these) |
| --- | --- | --- |
| HUB | `hl-hub`, `agent/tck-3182-hub` | `cmd/hub/**`, `internal/hub/**`, `go.mod`, `go.sum`, `Makefile`, `Dockerfile`, `compose.hub.yaml` (new), `.env.hub.example` (new), `deploy/helm/harnessly-hub/**` (new), `docs/hub/deploy.md` (new), `SECURITY.md` |
| AGENT | `hl-agent`, `agent/tck-3182-agent` | `cmd/agent/**`, `internal/agent/**`, `internal/hubproto/**` (new), `internal/agentlogin/**` (new), `internal/agentnet/**` (new: provider checks, proxy, SOCKS bridge), `internal/preflight/**`, `internal/agents/**`, `internal/launch/**`, `cmd/runtime/web_config.go` and its test, `cmd/runtime/hub_routes.go` (new) and the one line that registers it, `deploy/install/**` (new: `install.sh`, `embed.go`), `deploy/container/**` (new: entrypoint), `deploy/systemd/harnessly-agent.service`, `deploy/systemd/harnessly-runtime.service` (new), `docs/hub/machine.md` (new), `docs/configuration.md` |
| WEB | `hl-web`, `agent/tck-3182-web` | `web/**` (all of it, including the new `web/hub.html`, `web/vite.hub.config.ts`, `web/app/hub/**`, `web/hub_embed.go`, `web/hub_embed_none.go`) |
| LANDING | `gl-ai-landing`, `agent/tck-3182-landing` | the whole `ai-landing` repository |

Shared and owned by nobody (the orchestrator edits them at merge): `README.md`, `CHANGELOG.md`, `docs/README.md`,
`docs/hub/architecture.md`, `docs/hub/api.md`, `docs/hub/plan.md`, `compose.yaml`, `.env.example`.

Rules that keep the branches apart:

- New Go dependencies only in HUB's `go.mod`. AGENT uses the standard library and what `go.mod` already has
  (`BurntSushi/toml` for the policy, `coder/websocket`); if AGENT needs more, ask the orchestrator.
- HUB imports `internal/hubproto` (AGENT) and `web.HubDist()` (WEB); AGENT imports nothing of HUB's; WEB imports no
  Go. Until a dependency lands, build against its exact signature below — do not write a private copy.
- `Dockerfile` is HUB's: it builds the hub UI with WEB's `pnpm build:hub` script and copies AGENT's
  `deploy/container/entrypoint.sh` into the machine image.

## Contracts that land first (first commit of each builder, within the first hour)

| Builder | What | Exact shape |
| --- | --- | --- |
| AGENT | `internal/hubproto` | `const DialScheme = "Harnessly-Ed25519"`; `DialMessage(machineID string, t int64, nonce, host string) []byte`; `SignDial(priv ed25519.PrivateKey, machineID string, now time.Time, host string) (header string, err error)`; `type DialAuth struct{ MachineID string; T int64; Nonce, Sig string }`; `ParseDialHeader(h string) (DialAuth, error)`; `VerifyDial(pub ed25519.PublicKey, a DialAuth, host string, now time.Time) error` (time window only; the nonce memory is the hub's); `type Envelope struct{ V int; Epk, Nonce, Ct string }` with JSON tags `v, epk, nonce, ct`; `Seal(encPub []byte, machineID, purpose string, plaintext []byte) (Envelope, error)`; `Open(encPriv []byte, machineID, purpose string, e Envelope) ([]byte, error)`; frame and type structs of api.md (`Hello`, `Policy`, `PreflightReport`, `AgentStatus`, `ProviderCheck`, `ProxySummary`, `Job`, `Login`, `KeyCheck`, `RegisterRequest`, `RegisterResponse`) with the JSON names of api.md; `testdata/envelope.json` vectors |
| WEB | `web/hub_embed_none.go`, `web/hub_embed.go` | `//go:build !hubui` → `func HubDist() fs.FS { return nil }`; `//go:build hubui` → `//go:embed all:dist-hub` and `HubDist()` returning the sub-FS; the `build:hub` script writing `web/dist-hub` (`index.html` + `assets/`) |
| HUB | `internal/hub/store` migrations and `cmd/hub` skeleton | the tables of architecture.md; `GET /api/config` answering real configuration, so WEB can point its dev server at a running hub |

## HUB — the server

Packages (a suggestion; the boundaries matter, the names less):

| Package | Job |
| --- | --- |
| `cmd/hub` | flags/env → config, start, graceful stop |
| `internal/hub/config` | every `HUB_*` variable of api.md, `_FILE` variants, validation with clear start-up errors |
| `internal/hub/store` | `database/sql` over `modernc.org/sqlite` (`_pragma=foreign_keys(1)&_pragma=journal_mode(WAL)&_pragma=busy_timeout(5000)`) or `github.com/jackc/pgx/v5/stdlib`; `?` rebinding; embedded migrations; typed queries per table |
| `internal/hub/auth` | sessions and cookies, CSRF guard, rate limits, email codes, passkeys (`github.com/go-webauthn/webauthn`), OAuth for GitHub and Yandex (`golang.org/x/oauth2`), OIDC (`github.com/coreos/go-oidc/v3`), linking rules |
| `internal/hub/mail` | `Mailer` interface; SMTP (`net/smtp` with STARTTLS / implicit TLS) and log mailer (`DEV` marked); code and invite templates in Russian |
| `internal/hub/spaces` | spaces, slugs (Russian transliteration), memberships, invites |
| `internal/hub/machines` | registration codes, `/agent/register`, the local code file, machine registry and statuses, `agent_connections` cache |
| `internal/hub/link` | `/agent/v1`: signature check with a nonce memory, one link per machine (replace = 4011, revoke = 4010), request/response with timeouts, event fan-in, tunnels as `net.Conn` |
| `internal/hub/relay` | the owner-only agent endpoints of api.md mapped to agent ops and errors; job and login routing to SSE |
| `internal/hub/proxy` | `/m/<id>/*` and the subdomain mode: `httputil.ReverseProxy` with a `DialContext` that opens a tunnel; runtime session cache; header rules; tickets and `hl_run` |
| `internal/hub/sshinstall` | the hub's SSH key (`golang.org/x/crypto/ssh`), the `ssh-install` job |
| `internal/hub/events` | per-space SSE broker |
| `internal/hub/dist` | `/install` (from `deploy/install` embed), `/dl/manifest.json`, `/dl/<name>` |
| `internal/hub/api` | routing, JSON errors, UI file serving (`web.HubDist()` or `HUB_WEB_DIR`, SPA fallback for the UI routes) |

Deploy, in the same branch:

- `Dockerfile`: target `hub` — builds `web/dist-hub`, the hub with `-tags hubui`, cross-compiles `runtime` (with
  `-tags webui`) and `agent` for linux/darwin × amd64/arm64 into `/opt/harnessly/dist` with `manifest.json`; Debian
  slim (or distroless) running as non-root, `HUB_DATA_DIR=/var/lib/harnessly-hub` on a volume. Target `machine` — the
  `with-agents` image plus `harnessly-agent`/`harnessly-runtime` names and AGENT's entrypoint. Existing targets keep
  working.
- `compose.hub.yaml`: `hub` (SQLite on a volume, port on 127.0.0.1) and `machine` (target `machine`, registers from the
  shared code file, profile `container`, `via=local`). One `docker compose -f compose.hub.yaml up -d --build` gives a
  working single host.
- `deploy/helm/harnessly-hub`: Deployment with one replica and `strategy: Recreate`, Service, Ingress for the hub host
  and, when set, `*.<runtimeDomain>` (WebSocket read timeout 3600 s), Secret refs for `HUB_DATABASE_URL`, SMTP and
  OAuth, PVC only for SQLite, probes on `/healthz` and `/readyz`, values schema.
- `docs/hub/deploy.md`: single host with compose, a server with Caddy (hub host, optional wildcard), Kubernetes with
  Postgres; how to register GitHub, Yandex and an OIDC client (callback URLs); what path mode trusts.
- `SECURITY.md`: the hub's scope — sign-in, sessions, invites, machine registration, the runtime proxy, and the plain
  statement that the hub can run code on connected machines, with the machine's policy and kill switch as the brake.

Tests (table tests, `httptest`, SQLite in a temp dir; Postgres tests behind `HUB_TEST_POSTGRES_URL`):

- migrations apply on an empty database twice (idempotent), rebinding;
- email code: neutral start, TTL, 5 tries, rate limit per email and per /64, log mailer prints `DEV`;
- linking: verified email joins, Yandex never auto-joins (`account_exists`), last method cannot be removed,
  `HUB_SIGNUP=invite`;
- OAuth state/PKCE/nonce mismatch refused (fake provider with `httptest`), OIDC `email_verified=false`;
- passkey begin/finish with a software authenticator (go-webauthn test helpers);
- CSRF: cross-site and non-JSON changes refused, OAuth callbacks pass;
- invites: email mismatch, expiry, max uses, revoke, last owner;
- registration: code once, 30 min, profile from the code, local code renewal;
- dial: valid signature, wrong host, time skew, replayed nonce, revoked (4010), replace (4011);
- relay: agent error codes → HTTP, timeouts, `machine_offline`, bodies of key/env/proxy/code never in logs (capture
  the logger);
- proxy: a fake agent link + a fake runtime: path and subdomain mode, cookie replacement, `Set-Cookie` stripped,
  WebSocket through the tunnel, ticket single use, non-member refused.

Done when: `nice -n 10 go test -p 4 ./internal/hub/... ./cmd/hub/...` is green, `go vet` clean, `CGO_ENABLED=0 go build
./cmd/hub` works, and the [end-to-end check](#end-to-end-check) passes with the real agent.

## AGENT — the machine side

- `internal/hubproto` first (above), with tests: sign/verify round trip, tampered fields, time window, envelope
  vectors, wrong AAD fails.
- Registration: `harnessly-agent register` (flags of api.md), key generation, `machine.json` 0600, clear errors.
- Ed25519 dial in `internal/agent`: `AGENT_AUTH`, the signed header, the new close codes (4010 stop, 4011 redial,
  4012 wait an hour), start without the runtime secret. v1 HS256 dial and the `/v1` listener unchanged — their tests
  stay green.
- `link.subscribe` per-link event filter; v1 ops answer `policy_denied` on a hub link.
- Policy and kill switch: `policy.toml` (defaults, reload on change and SIGHUP), `disabled` file watched each second,
  `harnessly-agent off|on|status`, audit log; the route filter in front of the runtime for tunnels (HTTP-aware proxy
  on loopback; `terminal=false` denies `/api/terminal` and shell tab creation, `denyRoutes` by prefix after the base
  path; WebSocket upgrades pass).
- `runtime.session`: a page session token with the pair secret, 12 h, subject from the request.
- Preflight (`internal/preflight`): disk of the work folder, RAM (`/proc/meminfo`, `sysctl hw.memsize` + `vm_stat` on
  macOS), CPUs, `osName`, node, clock skew; the `checks` thresholds of api.md. Existing runtime preflight answers stay
  byte for byte (they are golden-tested).
- Agent status (`internal/agents/{claude,codex}`): `claude auth status` (JSON, exit code, auth mode, override by
  `ANTHROPIC_API_KEY` and friends), `codex login status`; replaces the "folder exists" check where the runtime reports
  logged-in.
- Install job: steps `system`, `provider`, `download`, `install`, `verify`; Claude via the native installer into
  `~/.local/bin`; Codex via npm into `~/.local` (Node 20+ required, else `system` fails with the message); `from:
  'provider'`.
- `internal/agentnet`: provider checks (DNS, TCP, TLS, light request, verdicts and fields of api.md), proxy settings
  and env files, the SOCKS5 → HTTP CONNECT bridge on `127.0.0.1` (RFC 1928/1929 by hand, no new dependency).
- `internal/agentlogin`: Claude link login (own tmux socket, pane ≥ 300 columns, `BROWSER=` empty, ANSI/OSC 8 stripped,
  URL found within 10 s else `failed` with the console hint, the code typed literally with `send-keys -l` then Enter,
  success by `claude auth status`, 10 min); Codex device login (`codex app-server` device code login, falling back to
  `codex login --device-auth` read from the screen; 15 min); console login (asks the runtime to open a terminal tab
  with the command typed — `POST <RuntimeAPI>/terminal-tab {command}` → `{ tabId, url }` in
  `cmd/runtime/hub_routes.go` — then polls status every 3 s); one login per machine.
- Keys and secrets: `key.deliver`/`key.verify`/`env.deliver`/`env.remove`/`gitkey.ensure`; env files 0600 with safe
  quoting; name rules of api.md.
- Launch lines source the env files for Claude and Codex (`internal/agents/*/launch.go` or `internal/launch`), with
  golden tests updated deliberately.
- Runtime: `RUNTIME_HUB_URL` → `hubUrl` in the page config (`cmd/runtime/web_config.go`).
- `deploy/install/install.sh` + `deploy/install/embed.go` (`package install; //go:embed install.sh; var Script []byte`),
  the systemd units, `deploy/container/entrypoint.sh` (registers from `AGENT_REGISTER_CODE` or
  `AGENT_REGISTER_CODE_FILE` when `machine.json` is missing, then runs runtime and agent, exits when either dies).
  `shellcheck` clean; `--dry-run` covered by a test that runs it in a temp root.
- `docs/hub/machine.md`: profiles, what the agent does and does not do on the machine, policy, kill switch, files,
  uninstall; `docs/configuration.md`: the new agent and runtime variables.

Done when: `nice -n 10 go test -p 4 ./internal/agent/... ./internal/hubproto/... ./internal/agentlogin/...
./internal/agentnet/... ./internal/preflight/... ./internal/agents/... ./internal/launch/... ./cmd/agent/...
./cmd/runtime/...` is green (cmd/runtime is long; run it once at the end), and the end-to-end check passes against
HUB's hub. Login flows are tested with fake `claude`/`codex` scripts on `PATH` that print the real CLIs' screens
(pinned in `testdata`), not against the vendors.

## WEB — the hub UI

- Separate entry: `web/hub.html`, `web/vite.hub.config.ts` (`base: '/'`, `outDir: 'dist-hub'`, dev proxy of `/api`
  and `/m` to `HUB_URL`, default `http://127.0.0.1:18540`), `pnpm build:hub`, and `build:hub` added to what
  `web-check` runs. Reuse `web/kit`, tokens and fonts; the runtime page's bundle must not grow.
- Screens of [api.md, UI routes](api.md#ui-routes), copy taken from the mockup «Инициализация (вариант)»
  (`/srv/ticksly-design/harnessly/project/Инициализация (вариант).dc.html`, read-only), Russian, the word
  «мероприятие» where one is needed and never «событие». Keys in both locales (`ru` from the mockup, `en`
  translated), the hub's locale `ru` by default.
- Mockup states the UI must have: sign-in vs sign-up toggle; passkey busy «Подтвердите на устройстве»; email sent with
  «Изменить» and the resend countdown from `resendAfter`; one `autocomplete="one-time-code"` input drawn as six cells
  with the dash, auto-submit at six digits; invite rows «Ещё один» and «Скопировать ссылку» → «Ссылка скопирована»;
  machine ways (hero + other ways, disabled ones with their sub-text from `Config`); profile choice with
  «Рекомендуем» and the full-access confirmation **before** the command is shown (the mockup draws it after a
  machine connects; the code carries the profile, so it must come first); command copy and «Ждём подключения…»
  until a `machine` event; SSH form with our key, checks list from `job` events; agents per machine tabs, statuses,
  install plan with a failed provider step («Серверы … не отвечают», Сервер / Ответ / Проверено «только что,
  напрямую|через прокси»), proxy form (SOCKS note, scope «Ко всем агентам» / «Только …», warning text),
  login tabs «По ссылке» / «В консоли» / «Ключ API» (Claude: link + paste code; Codex: link + device code + «Ждём
  подтверждения…»; console: «Открыть терминал» opening `consoleUrl` through `GET /api/machines/<id>/open` + path;
  key: «Вставлю сюда» sealed with `seal.ts` / «Положу на машину сам» with the `echo 'export …' >> ~/.profile` command
  and «Готово, проверить»); Gemini «Скоро»; access step (tokens sealed per machine, SSH key per machine, secrets);
  done summary and «Открыть первый чат»; the right-hand illustration of the mockup (static per step; it is a picture,
  not data).
- `web/app/hub/lib/seal.ts` (WebCrypto X25519 + HKDF + AES-GCM per api.md) with `seal.test.ts` reproducing
  `internal/hubproto/testdata/envelope.json`.
- Live data: one `EventSource` per open space; on reconnect refetch. No timers that pretend progress.
- Runtime page: `hubUrl` in `IAppConfig` (`web/app/platform/config.ts`); when set, a link back to the hub in the shell
  and sign-out to `<hubUrl>/api/auth/logout`.
- Galleries for the states (`?dev=<name>` already exists for the runtime page; same idea in the hub entry) so states are
  checkable without a hub.

Done when: `pnpm --dir web lint && pnpm --dir web typecheck && pnpm --dir web test && pnpm --dir web build &&
pnpm --dir web build:hub` pass, and the end-to-end check passes in a browser at phone (390×844) and desktop width.

## LANDING — ai-landing

- `HUB_URL` (environment, e.g. `https://hub.harnessly.ru`): the main CTA «Начать бесплатно» goes to `<HUB_URL>/signup`,
  «Войти» to `<HUB_URL>/signin`. The server substitutes the URL into the page at start (no client-side config fetch);
  `data-track` names kept. With `HUB_URL` empty the page behaves as today (the access-request form), so a deploy
  without the hub is safe.
- `SELFHOST_URL` (default `https://github.com/ly-solutions/harnessly/blob/main/docs/hub/deploy.md`): «Поставить у
  себя».
- Copy: two ways to use it — cloud (sign up, connect your server with one command, agents run on your machine, logins
  and keys stay there) and self-hosted (open source, Apache-2.0, one binary or `docker compose`, sign-in by email
  code, passkey, GitHub, Yandex ID or your OIDC). No legal pages. The access-request form stays as «Для команды:
  напишите нам».
- `service.yaml` / README: the two variables.
- Tests: the substitution (both set and empty), existing handler tests green.

Done when: `nice -n 10 go test ./...` in the landing repo is green and the page shows the right links with and without
`HUB_URL`.

## End-to-end check

Run by the orchestrator after merging the four branches into one test branch, on this VM, ports 18500–18599, no
Docker:

1. `make` builds; `pnpm --dir web build:hub`; hub with `-tags hubui` on `127.0.0.1:18540`,
   `HUB_PUBLIC_URL=http://127.0.0.1:18540`, SQLite in a temp folder, no SMTP, `HUB_DIST_DIR` with locally built
   binaries.
2. Sign up by email; the code comes from the hub log (`DEV`). Create a space; make a link invite.
3. Profile `full`, confirm, copy the command; run it with `HOME` pointed at a temp folder and the runtime and agent
   ports in the range (`--dry-run` first). The machine turns `online` in the UI with its preflight line.
4. Agents: statuses shown; a provider check gives a verdict; set and clear a proxy; open «В консоли» and see the
   terminal tab through `/m/<id>/`; deliver a fake key (the check says `rejected`, the env file exists 0600, the hub
   log and database do not contain it).
5. «Открыть первый чат» opens the runtime page through the hub; a terminal works; sign out works.
6. `harnessly-agent off` → the machine goes `offline` within seconds; `on` → back. Revoke in the UI → the agent logs
   the revocation and stops dialing.
7. Stop everything started.
