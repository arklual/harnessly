# Sinopia Studio — этап 3: гостевая ссылка (без входа)

**Goal:** владелец выпускает ссылку `https://sinopia.ticksly.ru/s/<токен>`; кто угодно открывает прототип без входа (доски, переходы, устройства), при праве «комментировать» оставляет комментарий под своим именем точкой на доске; владелец получает push, видит комментарии, продлевает срок и отзывает ссылку.

**Spec:** https://ai.ticksly.ru/agents/docs/designly-lichnoe-obschee-po-ssylke-34rxn1, разделы «Ссылка наружу», «Доступ на время → Ссылка на время», «Комментарии → Гость» (TCK-3177). Локальная копия: `/tmp/claude-1001/-home-coder-workspace-ticksly/8a48e2b8-8c00-4031-976b-b6c600718259/scratchpad/designly-spec.md`.

## Решения (rulings) против спеки — сегодняшний срез

- **Файлы — прокси к рантайму владельца, не снимок в S3.** Шлюз (k8s) уже ходит в рантаймы (`share-gateway.mjs`); гость получает файлы проекта через шлюз по 60-секундному токену. Цена: машина выключена — ссылка показывает «Машина владельца недоступна». S3 и «закреплённая версия» — этап 5.
- **Домен — `sinopia.ticksly.ru`** (решение Сергея; `*.ticksly.ru` уже резолвится на ingress). Куки ticksly.ru до досок не доходят: доска отдаётся с заголовком `Content-Security-Policy: sandbox allow-scripts …` и грузится в `<iframe sandbox="allow-scripts …">` без `allow-same-origin` — непрозрачный origin, `document.cookie`/storage недоступны, просмотрщик она не трогает.
- **Комментарии гостей — своя таблица `design_guest_comments`**, не обобщённые `doc_threads` (этап 4 сольёт). Без ответов владельца, снимков рендером, «В чат» — этап 4.
- **Токен хранится открыто** (`design_share_links.token`), чтобы владелец мог скопировать ссылку снова и продление не меняло адрес. База и так правда о доступе.
- «Состояния» (`design_states`), пароль, политика организации, напоминания о сроке ссылки — не сегодня.

## Global Constraints

- Права ссылки: `view`, `comment`. Сроки: `1h`, `1d`, `7d` (по умолчанию), `30d`, ISO-дата с зоной, `null` (бессрочно). Срок проверяется на каждом запросе по `now()`.
- Выпускать, менять и отзывать ссылки может тот, кто «управляет доступом» (`mayManage`, как у приглашений этапа 2).
- Тексты русские, UI минималистичный: название крупнее всего, без счётчиков и техстатусов, без нативных `<select>`, без inline-стилей в React, анимация закрытия у поповеров.
- Коммиты `type(scope): текст (TCK-3177)`, без апострофов, стейджить поимённо.

## Контракт шлюз ↔ рантайм

Рантайм, открытый маршрут (без сессии, в списке `openOrToken`):

`GET /agents/api/ticksly/design-public/<project>` и `GET /agents/api/ticksly/design-public/<project>/<path…>`

- Заголовок `x-ticksly-design-token`: JWT HS256, ключ `HKDF-SHA256(secret пары, salt "ticksly", info "design-public/v1", 32 байта)` — так же, как share-read (`shareReadKey` в `share-gateway.mjs`, `TokenConfig` в `internal/share/token.go`), но со своим info. Клеймы: `aud: "ticksly-design-public"`, `prj: <project id>`, `iat`, `exp` (не дольше 120 с от `iat`). Нет/битый/просрочен → 401; `prj` ≠ проект пути → 403.
- Без пути: `200 application/json` `{ "title": string, "boards": [{ "id", "title", "path", "w", "h" }] }` — тот же список досок и порядок, что видит владелец в Sinopia.
- С путём: файл из `project/` проекта; `support.js` — тем же резолвером релиза, что обычная отдача доски. Любой сегмент на `.` → 404; выход за корень проекта (в т.ч. симлинком) → 404; неизвестный проект/файл → 404. `Content-Type` по расширению, тело потоком, предел 32 МБ на файл. Заголовки ответа рантайма шлюз гостю не передаёт (кроме Content-Type).
- Какой рантайм: шлюз пробует рантаймы автора ссылки (`created_by`) по очереди, пока не получит не-502.

## Шлюз (llm-platform-hl)

**Таблицы (миграция 0026, только добавление):**

```
design_share_links (id uuid pk, project_id → design_projects on delete cascade, token text unique, title text default '',
  rights text check in ('view','comment'), expires_at timestamptz null, revoked_at timestamptz, opens int default 0,
  last_opened_at timestamptz, created_by text, created_at timestamptz default now())
design_guest_comments (id bigserial pk, link_id uuid → design_share_links on delete cascade, project_id text,
  board text, x real null, y real null, text text, guest_id text, guest_name text, created_at timestamptz default now())
```

**API для вошедших** (под `DESIGN_ACCESS_PREFIX`, рядом с приглашениями):

- `GET  …/projects/<id>/shares` → `[{ id, title, rights, expiresAt, revokedAt, opens, createdAt, url, comments }]` (только активные и отозванные за 30 дней; `comments` — число).
- `POST …/projects/<id>/shares` `{ title?, rights, ttl }` → 201 ссылка (токен 128 бит, base64url).
- `PATCH …/projects/<id>/shares/<linkId>` `{ ttl?, rights?, title? }` → ссылка (адрес тот же).
- `DELETE …/projects/<id>/shares/<linkId>` → отзыв (revoked_at).
- `GET  …/projects/<id>/guest-comments` → `[{ id, linkId, linkTitle, board, x, y, text, name, at }]` (роль ≥ view).
- Журнал `design_access_log`: `share.create`, `share.update`, `share.revoke`, `share.comment`.

**Публичный хост** `SINOPIA_HOST` (по умолчанию `sinopia.ticksly.ru`): ранний маршрут по `Host` до `authorize()`, как `previewSlot`; upgrade/WebSocket — закрыть. Куки и заголовки гостя наверх не уходят.

- `GET /s/<token>` → просмотрщик (HTML, всё встроено). Неизвестный → 404 «Ссылка не найдена», отозвана → 410 «Ссылка отозвана», истекла → 410 «Срок ссылки истёк». `opens += 1` на каждый показ страницы.
- `GET /s/<token>/index.json` → `{ title, rights, expiresAt, boards }`.
- `GET /s/<token>/f/<path>` → файл. Заголовки: `Content-Security-Policy: sandbox allow-scripts allow-popups allow-forms allow-modals; default-src 'self' data: blob: https://unpkg.com https://fonts.googleapis.com https://fonts.gstatic.com 'unsafe-inline' 'unsafe-eval'; connect-src 'self' data: blob:; frame-ancestors https://<SINOPIA_HOST>`, `Access-Control-Allow-Origin: *`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex, nofollow`, `Cache-Control: private, max-age=30`.
- `GET /s/<token>/comments` → `[{ id, board, x, y, text, name, at }]` этой ссылки (только при `rights = comment`, иначе 403).
- `POST /s/<token>/comments` `{ guestId, name, text, board, x, y, hp }` → 201. name 1..60, text 1..2000 (только текст), x/y ∈ [0,1] или null, `hp` (ловушка) должен быть пуст. Push владельцу и управляющим через `design_notify`: заголовок «Комментарий к «<название проекта>»», текст «<имя>: <начало текста>», адрес — ссылка гостя.
- Лимиты в памяти по токену+IP: страницы/файлы 600 в минуту, комментарии 10 в минуту. Ответ 429 страницей.
- Страница просмотрщика: `default-src 'none'` + свой nonce для встроенных скрипта и стиля, `frame-src 'self'`, `noindex`.

**Просмотрщик** (ванильный JS/CSS внутри страницы, светлая/тёмная тема по системе):

- Шапка: название проекта (крупнее всего), выбор доски (свой список, не `<select>`), устройства «Телефон 390 · Планшет 834 · Ноутбук 1280 · Доска» (по умолчанию — ширина доски), тихая строка «Ссылка действует до 28 октября» при сроке.
- Поле: `iframe sandbox="allow-scripts allow-popups allow-forms allow-modals"` с `src = f/<path доски>`, ширина устройства, высота доски, вписывается в экран масштабом. Доска и устройство — в `#b=<id>&d=<device>`.
- При `comment`: кнопка «Комментировать» → поверх доски слой, клик ставит точку (x, y в долях доски) → поповер: имя (только в первый раз, храним `name`+`guestId` в localStorage) и текст → «Отправить» (пессимистично: ждём 201). Точки комментариев текущей доски на поле, список справа (на телефоне — нижняя шторка). Общий комментарий к доске без точки — тоже можно.
- Телефон: доска на весь экран, доски/устройства/комментарии в нижней панели.
- Ошибка машины → «Машина владельца недоступна, попробуйте позже».

## Рантайм и диалог (harnessly)

- Маршрут `design-public` по контракту выше (`internal/design` + регистрация в `cmd/runtime`), тесты: токен (нет/чужой ключ/просрочен/чужой prj), точка-сегменты, выход симлинком, индекс, support.js через релиз.
- Диалог «Поделиться» → «Настройки ссылок»: блок «Ссылка без входа» над приглашениями: список гостевых ссылок (название или «Ссылка», права, «до 28 окт» / «бессрочно», «Скопировать», меню: продлить на 7 дней, сделать «смотреть»/«комментировать», отозвать), форма новой ссылки (название, права «Может смотреть/комментировать», срок 1 час/1 день/7 дней/30 дней/бессрочно; по умолчанию 7 дней) → «Создать ссылку» → ссылка скопирована. Ходит в API шлюза выше тем же клиентом, что приглашения. Текст пояснения: «Откроется без входа в Ticksly — для заказчиков и всех, у кого нет аккаунта.»
- Блок виден только тем, кто управляет доступом.
