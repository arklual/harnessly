# Sinopia Studio — этап 2: доступ к проектам

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** новый проект личный; владелец даёт доступ команде или людям с ролью и сроком, выпускает ссылку-приглашение на время, отзывает точечно; вошедший без доступа просит его, владелец одобряет из push.

**Architecture:** правда о доступе — Postgres шлюза (llm-platform-hl): шлюз знает почту каждого вызова из Teleport, рантайму нельзя верить про чужих. Веб ходит в API доступа шлюза напрямую. Ingest после каждого изменения, при подключении агента и раз в минуту шлёт каждому рантайму человека снимок его прав (`design.access`, RPC шлюз→агент→рантайм); рантайм хранит снимок в файле и по нему фильтрует список, маршруты проекта, доски сервера библиотеки, команды `harnessly design` и хук агента. Без снимка рантайм ведёт себя как сейчас — порядок выката любой.

**Tech Stack:** Go (harnessly: `internal/agent`, `internal/design`, `cmd/runtime`), React + TS + vitest (`web/app/next`), TS + Postgres + vitest (llm-platform-hl: `db/migrations`, `src/lib/data`, `src/cluster`, `src/ingest`, `deploy/ticksly/teleport-gateway.mjs`).

**Spec:** https://ai.ticksly.ru/agents/docs/designly-lichnoe-obschee-po-ssylke-34rxn1 (TCK-3177), разделы «Доступ» (все подразделы), «Доступ на время» (ссылка-приглашение и роль на время).

**Репозитории и ветки:**
- harnessly: `/home/coder/workspace/harnessly/.worktrees/tck-3177-sinopia`, ветка `agent/tck-3177-sinopia` (поверх этапа 0).
- llm-platform-hl: `/home/coder/workspace/llm-platform-hl/.worktrees/tck-3177-access`, ветка `agent/tck-3177-access` от `origin/main`.

## Global Constraints

- Роли (строки на проводе и в БД): `owner`, `manage`, `edit`, `comment`, `view`; уровень команды: `none`, `view`, `comment`, `edit`. Порядок силы: view < comment < edit < manage < owner. Личная роль выше командной (берётся максимум).
- Сроки: `1h`, `1d`, `7d`, `30d`, дата, бессрочно (`null`). Срок проверяется на каждом запросе (шлюз — по `now()`, рантайм — по `until` в снимке).
- Новый проект — личный (`team = none`). Проекты без строки в БД и без `.owner.json` v2 — «Команда, править» (перенос: ничего не пропадает).
- Делиться дальше: `owner`, `manage`; `edit` — только если у проекта `editors_can_share = true` (по умолчанию false).
- Один открытый запрос человека на проект; после отказа новый — не раньше 24 ч.
- Ссылка-приглашение — только для вошедших, роль до `edit`, срок ссылки ≤ 7 дней, `max_uses` по желанию; вошедший по ней — отдельная строка в «Люди» с `via_invite`.
- Журнал: каждая выдача, смена, отзыв, истечение (`actor = 'system'`), запрос, решение, приглашение, передача владения.
- Имя в UI — Sinopia Studio. UI: минимализм, без счётчиков/бейджей, без inline styles, без нативных `<select>`, `null` ≠ пусто, мутации pessimistic, закрытия с анимацией.
- Честная граница (в доке и в UI нигде не обещать больше): этап закрывает проект в интерфейсе, командах и хуке агента; файлы в общей папке на ФС закрываются в этапе 2b (ACL и пользователь синка — инфраструктура, решение Сергея).
- Миграции llm-platform-hl: только добавляющие, номер следующий свободный (`0025`), никогда не править применённую.
- Проверки на runner-2 — под `nice -n 19 ionice -c3`; e2e — только standalone-рантайм; тестовая Postgres — `TEST_DATABASE_URL` (как в `tests/ticksly/data/doc-threads.test.ts`), новые тесты БД — в `SHARED_DATABASE_TESTS`.

## Контракт между репозиториями

```
// шлюз → агент → рантайм (RPC, ответ {ok:true})
{ op: "design.access", enforce: true, at: "<iso>",
  projects: { "<project id>": { role: "owner"|"manage"|"edit"|"comment"|"view", owner: "<email>", ownerName: "<name>", until: "<iso>"|null } },
  team: { "<project id>": "none"|"view"|"comment"|"edit" } }   // все проекты в БД; роль человека уже свёрнута в projects

{ op: "design.notify", title, body, url, tag }                  // push владельцу/просящему; url начинается с /agents/design/

// агент → шлюз (события, без ответа)
{ event: "design.created", project: "<id>" }   // проект создан этим рантаймом → владелец = человек рантайма, team = none
{ event: "design.claim",   project: "<id>" }   // .owner.json этого рантайма у проекта без строки в БД → владелец, team = edit
```

HTTP API шлюза (человек = `auth.identity.sub`), префикс `/agents/api/ticksly/design/access`:

| Метод и путь | Кто | Что |
|---|---|---|
| `GET /:project` | любой вошедший | `{role, owner, ownerName, team, canManage, editorsCanShare, request?}`; для `canManage` ещё `people[]`, `invites[]`, `requests[]` |
| `PUT /:project/team` `{level}` | manage | уровень команды |
| `PUT /:project/people/:email` `{role, ttl}` | manage | выдать/сменить роль, срок |
| `DELETE /:project/people/:email` | manage | отозвать одному |
| `POST /:project/requests` `{level: comment|edit, message}` | вошедший без такой роли | запрос; 409 если открыт, 429 если отказ < 24 ч |
| `POST /:project/requests/:id` `{decision: allow|deny, role?, ttl?}` | manage | решение |
| `POST /:project/invites` `{role, roleTtl, ttl, maxUses?, title}` → `{token, url}` | manage | ссылка-приглашение |
| `DELETE /:project/invites/:id` | manage | отозвать ссылку |
| `POST /invites/:token/accept` → `{project, role, until}` | вошедший | принять; 410 истекла/отозвана/исчерпана |
| `POST /:project/revoke-all` | owner | люди (кроме владельца), команда → none, ссылки |
| `POST /:project/owner` `{email}` | owner (или любой с `edit`, если владельца нет) | передать / взять владение |
| `PUT /:project/settings` `{editorsCanShare}` | owner | настройка |
| `GET /:project/log` | manage | журнал, новые сверху, 100 строк |

Ошибки: `{error: "<текст по-русски>", code}`; коды 400/403/404/409/410/429.

## Review Focus

1. Срок роли вышел между минутными проходами — рантайм уже не пускает (сравнивает `until` с часами), шлюз не отдаёт роль. Тесты в G1 и H2.
2. Шлюз недоступен, рантайм перезапустился — снимок читается из файла, личные проекты не открываются всем. Тест в H2.
3. Старый шлюз без `design.access` / рантайм без снимка — всё видно как раньше, ничего не ломается. Тест в H2.
4. Отзыв, пока у человека открыта доска и работает агент — следующий запрос к доске 403 «Нет доступа», хук агента отказывает в записи. Тест в H2.
5. Гонка двух одобрений одного запроса / двух принятий последнего места приглашения — одна строка, `uses ≤ max_uses`. Тест в G1.

---

## Шлюз (llm-platform-hl)

### Task G1: Таблицы и слой данных доступа

**Files:** Create `db/migrations/0025_design_access.sql`, `src/lib/data/design-access.ts`, `src/types/design-access.ts`, `tests/ticksly/data/design-access.test.ts`; Modify `vitest.config.ts` (`SHARED_DATABASE_TESTS`).

Таблицы: `design_projects(project_id text pk, owner_email text null, owner_name text, team_level text default 'none', editors_can_share bool default false, created_at)`, `design_members(project_id, person_email, role, granted_by, granted_at, expires_at null, via_invite uuid null, pk(project_id, person_email))`, `design_access_requests(id uuid pk, project_id, person_email, level, message, status open|allowed|denied, decided_by, decided_at, created_at)` + частичный unique `(project_id, person_email) where status='open'`, `design_invites(id uuid pk, project_id, token_hash text unique, title, role, role_ttl interval null, expires_at, max_uses int null, uses int default 0, revoked_at null, created_by, created_at)`, `design_access_log(id bigserial, project_id, actor, action, subject, details jsonb, at)`. Триггер/функция `pg_notify('design_access', project_id)` на изменения проектов и людей.

**Interfaces — Produces:** `effectiveRole(db, project, email, now): Role|null`, `snapshotFor(db, email, now): {projects, team}` (форма контракта), `projectAccess(db, project, email)`, мутации `setTeam`, `grant(…, ttl)`, `revoke`, `request`, `decide`, `createInvite → {token}` (токен 32 байта base64url, в БД только sha256), `acceptInvite` (одна транзакция, `uses < max_uses` в `update … where … returning`), `revokeAll`, `transferOwner`, `setEditorsCanShare`, `expireDue(now) → {expired:[{project,email}], remind:[…]}`, `registerCreated(project, email, name)`, `registerClaim(project, email, name)`; все мутации пишут журнал.

- [ ] **Step 1: Тесты** (`TEST_DATABASE_URL`): `owner sees owner`, `team level applies to anyone`, `personal role beats team`, `expired role is gone before the sweep`, `one open request; deny blocks 24h`, `invite accept is atomic at max_uses` (два параллельных accept при `max_uses=1` → один успех), `revoke-all keeps owner`, `snapshot has every project with the person's folded role`, `log records every mutation`.
- [ ] **Step 2–4:** FAIL → реализовать → PASS.
- [ ] **Step 5: Commit** `feat(design-access): tables and data layer for project access (TCK-3177)`

### Task G2: HTTP API доступа в шлюзе

**Files:** Create `src/cluster/design-access.ts`, `tests/ticksly/cluster/design-access.test.ts`; Modify `deploy/ticksly/teleport-gateway.mjs` (рядом с docs ~:447), `docs/ticksly/` (новый `design-access.md`: таблица маршрутов, правила).

**Interfaces:** Consumes G1. Produces маршруты из таблицы контракта; после мутации — `design.notify` через тот же механизм, что `docs.notify` (`defaultRuntimeOf`): запрос → всем с manage («<Имя> просит правку «<проект>»», url `/agents/design/<project>?access=requests`); решение → просящему («Доступ выдан» / «Отклонён»).

- [ ] **Step 1: Тесты** по одному на строку таблицы (права: не-manage получает 403 на каждой мутации; `edit` делится только при `editorsCanShare`), `request 409/429`, `accept 410`.
- [ ] **Step 2–4:** FAIL → реализовать → PASS.
- [ ] **Step 5: Commit** `feat(gateway): design access API (TCK-3177)`

### Task G3: Рассылка снимков, регистрация проектов, сроки

**Files:** Create `src/ingest/design-access.ts`, тест; Modify `src/lib/agent/protocol.ts` (`design.access`, `design.notify` в запросах; `design.created`, `design.claim` в событиях), `src/ingest/agent-link.ts` (диспатч событий), `src/ingest/main.ts` (запуск).

**Interfaces:** Consumes G1, контракт. Produces: `LISTEN design_access` → пересчитать и разослать снимки всем людям с ролью в проекте + владельцу + (если менялся уровень команды) всем людям флота; при `hello`/подключении агента — снимок его человеку; тик 60 с: `expireDue` → журнал `expired` (actor `system`), рассылка, push «Ссылка/роль закроется завтра · Продлить» владельцу и человеку за сутки (один раз: отметка `reminded_at` в members/invites — добавить колонку в G1, если её нет). Ошибка доставки одному рантайму не валит остальных.

- [ ] **Step 1: Тесты:** `created event registers owner as personal`, `claim registers team edit only when no row`, `change pushes snapshot to affected runtimes`, `hello pushes snapshot`, `sweep expires and pushes`, `reminder once`.
- [ ] **Step 2–4:** FAIL → реализовать → PASS.
- [ ] **Step 5: Commit** `feat(ingest): design access snapshots to runtimes, expiry sweep (TCK-3177)`

## Рантайм (harnessly)

### Task H1: Операции агента и хранение снимка

**Files:** Modify `internal/agent/protocol.go`, `internal/agent/agent.go` (case `design.access`, `design.notify` → маршруты рантайма, как `docs.notify`), агентский эмит событий; `cmd/runtime/` — маршруты `<platform>/design/access` (принять снимок, только `MachineAgent(r)`) и `<platform>/design/notify` (web push, url обязан начинаться с `/agents/design/`), `oldroutes.go` список; Create `internal/design/accessfile.go` (атомарная запись `<data>/design-access.json`, чтение при старте).

**Interfaces — Produces:** `type AccessSnapshot struct{ Enforce bool; At time.Time; Projects map[string]Grant; Team map[string]string }`, `type Grant struct{ Role, Owner, OwnerName string; Until *time.Time }`; `(*Library).SetAccess(AccessSnapshot)`, `(*Library).Access() (AccessSnapshot, bool)`; эмит `design.created`/`design.claim` через агента (функция `EmitDesignEvent(kind, project string)` или существующий путь событий).

- [ ] **Step 1: Тесты:** `agent relays design.access to the runtime`, `snapshot survives restart`, `notify refuses foreign url`, `only the machine agent may post a snapshot`.
- [ ] **Step 2–4:** FAIL → реализовать → PASS.
- [ ] **Step 5: Commit** `feat(agent): design access snapshot and notify ops (TCK-3177)`

### Task H2: Роль в рантайме и где она применяется

**Files:** Create `internal/design/access.go`, `access_test.go`; Modify `owner.go` (новый проект пишет `{"v":2,…,"private":true}`), `cmd/runtime/v2_designly.go` (Create → эмит `design.created`; Library → фильтр и поле `role`; при чтении `.owner.json` v1 этого рантайма у проекта без строки в снимке → один раз `design.claim`), `server.go` / маршруты проекта / сервер библиотеки, `claims.go` / `pagecmds.go` (правка требует `edit`), `guard.go` (хук: путь внутри проекта с ролью меньше нужной → отказ с текстом «Нет доступа к проекту «X»: попросите владельца — <имя>»), `wire/designly.go` (`Role` в элементе списка, ошибка `no_access` с владельцем).

**Interfaces — Produces:** `(*Library).RoleOf(id string, who Identity, now time.Time) Role` — порядок: нет снимка или `!Enforce` → `edit` (как сейчас); грант в снимке с `until > now` → его роль; `.owner.json` этого рантайма → `owner`; уровень команды из снимка; проект без строки и без v2 `private` → `edit`; иначе — нет роли. Отказ на маршруте: 403 `{code:"no_access", owner, ownerName}`; доска сервера библиотеки — страница «Нет доступа» (короткий HTML без деталей).

- [ ] **Step 1: Тесты:** по строке на каждый шаг порядка `RoleOf`, `expired grant is refused before the next snapshot`, `listing hides projects without a role`, `board route 403 after revoke`, `page edit needs edit`, `guard refuses read of a hidden project and write with view`, `create marks private and emits created`, `v1 own owner file emits claim once`.
- [ ] **Step 2–4:** FAIL → реализовать → PASS.
- [ ] **Step 5: Commit** `feat(design): projects are personal by default, the runtime enforces access (TCK-3177)`

### Task H3: «Поделиться» и запрос доступа в вебе

**Files:** Create `web/app/next/features/designly/access/` (`api.ts` — клиент API шлюза, `share-dialog.tsx`, `access-people.tsx`, `access-invites.tsx`, `access-requests.tsx`, `access-log.tsx`, `ttl-picker.tsx`, `no-access.tsx`, `invite-accept.tsx`, CSS-файл фичи, тесты); Modify `site-view.tsx` (кнопка «Поделиться» в шапке ~:90 открывает диалог; «Запросить правку» для view/comment; 403 `no_access` → `no-access.tsx`), маршрут приёма приглашения `/agents/design/invite/:token`, обработка `?access=requests` (открыть диалог на запросах), тексты `next.designly.access.*`.

**Interfaces:** Consumes HTTP API G2 (путь через тот же клиент, что Documents ходит в `/agents/api/ticksly/docs`), `role` в списке (H2).

Экран: блоки «Люди» (роль — свой выпадающий список, срок через `ttl-picker`, «до 30.10» рядом с ролью, «Убрать»; пригласить по имени/почте — поиск людей `GET /agents/api/ticksly/docs/people`), «Команда» (нет / смотреть / комментировать / править), «Ссылки-приглашения» (название, роль, срок роли, срок ссылки, «первые N», копировать, отозвать), «Запросы» (Разрешить с выбором роли и срока / Отклонить), «Журнал» (свёрнут), «Опасное» (Отозвать всё, Передать владение — с подтверждением). Просящий: карточка «Нет доступа · Запросить» (уровень, сообщение), после — «Запрос отправлен».

- [ ] **Step 1: Тесты:** `manager sees people, team, invites, requests`, `viewer sees only own role and request button`, `grant waits for the server before showing` (pessimistic), `ttl picker offers 1h 1d 7d 30d date forever`, `no access card sends a request and shows sent`, `invite accept opens the project`, `loading is a skeleton after 150 ms, not empty`.
- [ ] **Step 2–4:** FAIL → реализовать → PASS.
- [ ] **Step 5: Commit** `feat(web): Sinopia Studio share dialog and access requests (TCK-3177)`

## Выкат

### Task R: e2e, релиз, проверка

- [ ] standalone-рантайм + локальный шлюз/ingest с тестовой Postgres: сценарий «создал → личный, второй человек не видит → запрос → одобрение на 1 ч → видит → отзыв → 403» (Playwright, `web/e2e`).
- [ ] harnessly: MR в `gl/main`, CHANGELOG, тег следующей версии после 0.15.21 (TCK-3156 не обгонять); llm-platform-hl: пин версии в `deploy/ticksly/runtime/machine-agent.env`, MR, тег, ручная джоба `llm-platform-runtime-production` (за ней сами — gateway и ingest с миграцией). Перед джобой — строка Сергею «Качу на прод …».
- [ ] На проде: новый проект Сергея не виден Роме (через рантайм `ticksly-rsk` на runner-2 — список), старые проекты видны всем, журнал пишется. Комментарий в TCK-3177.
