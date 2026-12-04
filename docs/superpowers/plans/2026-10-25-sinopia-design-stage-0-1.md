# Sinopia Studio — этапы 0 и 1: скорость досок и дизайн из чата

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** доска открывается за ~1–2 с вместо 6–8 с, а дизайн из любого чата создаётся кодом рантайма и наполняется агентом по явному вызову навыка.

**Architecture:** этап 0 меняет только то, как сервер библиотеки и веб отдают и показывают доски: одинаковые файлы получают один адрес по хэшу (один скачок и один разбор на все доски и проекты), React/ReactDOM/Babel отдаются из рантайма вместо unpkg, переходы между страницами идут внутри уже открытого слота превью. Формат Claude Design и движок `support.js` не меняются. Этап 1 добавляет создание проекта без нового диалога, команду `harnessly design info`, навык `harnessly:design` в плагине, который рантайм уже ставит агентам, пункт «Sinopia Studio» в меню «+» и карточку проекта в ленте, которую рисует рантайм по своему состоянию.

**Tech Stack:** Go 1.x (рантайм, `internal/design`, `internal/hlcli`, `internal/agentskills`), React + TypeScript + vitest (`web/app/next`), Playwright (замер).

**Spec:** https://ai.ticksly.ru/agents/docs/designly-lichnoe-obschee-po-ssylke-34rxn1 (TCK-3177), разделы «Скорость», «Дизайн из любого чата», «Поверх Claude Code», «Название».

## Global Constraints

- Имя в интерфейсе — **Sinopia Studio** (по-английски). Код, пакеты, команды и пути (`design`, `designly`, `/srv/ticksly-design`) не переименовываются.
- Формат Claude Design не трогаем: `*.dc.html`, `support.js`, `canvas.json` не правим; своё кладём рядом (сервер, инъекция в HTML, кэш).
- Только публичные точки расширения Claude Code и Codex: плагин (`--plugin-dir`), навыки, флаги. Экран TUI не читаем в новом коде.
- UI: минимализм, без счётчиков и бейджей, скелет с задержкой 150 мс, закрытия с анимацией, без inline styles, без нативных `<select>`, состояние загрузки `null` ≠ пусто, мутации pessimistic.
- Проверки на runner-2 — под `nice -n 19 ionice -c3`; e2e — только в отдельном standalone-рантайме, не через прод-рантайм Сергея.
- Версии вендорных файлов ровно те, что зашиты в `support.js`: `react@18.3.1`, `react-dom@18.3.1`, `@babel/standalone@7.29.0`; их sha384 совпадают с `REACT_SRI`, `REACT_DOM_SRI`, `BABEL_SRI`.

## Review Focus

1. Файл доски поменялся, а адрес по хэшу закэширован навсегда — обязано появиться новое содержимое со следующей загрузкой HTML (новый хэш), старое не залипает. Тест в Task 1.
2. Файл с одинаковым хэшем в двух проектах с разными правами чтения — адрес по хэшу не должен отдавать файл проекта, которого нет в индексе (только файлы, уже прошедшие проверку пути при рендере HTML). Тест в Task 1.
3. Агент в обычном чате не установил навык (старый рантайм, `RUNTIME_AGENT_SKILLS=off`) — карточка проекта всё равно появляется, сообщение агенту содержит путь проекта текстом, а не только вызов навыка. Тест в Task 9.
4. Создание проекта из чата прошло, а отправка сообщения в чат упала (агент занят меню, сеть) — проект не теряется: карточка показывает «Не отправилось · Повторить», повтор не создаёт второй проект. Тест в Task 9.
5. Переход между страницами, когда слот превью истёк (кука слота умерла), — страница всё равно открывается через новый `openPreview`, без белого экрана. Тест в Task 4.

---

## Этап 0 — скорость

### Task 1: Адреса по хэшу для тяжёлых файлов

**Files:**
- Create: `internal/design/hashed.go`
- Modify: `internal/design/server.go` (`withAssetVersions` ~:457, маршрутизация запросов, где обрабатывается `scriptPath`)
- Test: `internal/design/hashed_test.go`

**Interfaces:**
- Produces: `const hashedPrefix = "/__h/"`; `type hashIndex struct` с `func (x *hashIndex) urlFor(real string, st os.FileInfo) (string, bool)` и `func (x *hashIndex) lookup(hash string) (real string, ok bool)`; поле `hashed *hashIndex` у `Library`.
- Адрес: `/__h/<первые 32 hex sha256>/<base name>`; только для файлов ≥ `hashedMinBytes = 64 * 1024`; кэш хэша по ключу `(real path, FileVersion(st))`.

- [ ] **Step 1: Написать падающие тесты** `TestHashedSameFileTwoProjectsOneURL` (два проекта, одинаковый файл 100 КБ по путям `lib/_ds_bundle.js` и `_ds/x/_ds_bundle.js` → в HTML обоих один и тот же `/__h/<hash>/_ds_bundle.js`), `TestHashedServesImmutable` (GET → 200, `Cache-Control` = `immutable`, тело байт в байт), `TestHashedChangedFileNewURL` (перезапись файла → новый адрес в HTML, старый адрес → 404), `TestHashedUnknownHash404`, `TestHashedOnlyIndexedFiles` (файл, который ни один отданный HTML не назвал, по хэшу не отдаётся), `TestHashedSmallFileKeepsTkv` (файл < 64 КБ остаётся с `?tkv=`).
- [ ] **Step 2:** `nice go test ./internal/design -run Hashed` → FAIL.
- [ ] **Step 3: Реализовать.** `withAssetVersions` при наличии индекса заменяет URL тяжёлого файла на `urlFor`; обработчик `hashedPrefix` берёт файл через `lookup`, отдаёт `serveStatic` с `immutable` (gzip как у прочих). Индекс в памяти, ограничен 4096 записями (вытеснение старейших).
- [ ] **Step 4:** `nice go test ./internal/design` → PASS (включая старые golden-тесты; golden с `?tkv=` для тяжёлых файлов обновить осознанно).
- [ ] **Step 5: Commit** `feat(design): heavy board assets get one content-addressed URL across boards and projects (TCK-3177)`

### Task 2: React, ReactDOM и Babel из рантайма вместо unpkg

**Files:**
- Create: `internal/design/vendor/react.production.min.js`, `react-dom.production.min.js`, `babel.min.js` (скачать один раз, проверить sha384 против SRI из `support.js`), `internal/design/vendor.go`
- Modify: `internal/design/server.go` (`withClient` ~:390 — добавить скрипт `window.__resources` первым в `<head>`, до `support.js`)
- Test: `internal/design/vendor_test.go`

**Interfaces:**
- Produces: `const vendorPrefix = "/__vendor/"`; карта `vendorFiles map[string]vendorFile{URL (unpkg), Name, SRI}` из трёх записей; `func resourcesScript() string` → `<script>window.__resources={"https://unpkg.com/react@18.3.1/umd/react.production.min.js":"/__vendor/react@18.3.1.js",…}</script>`.

- [ ] **Step 1: Тесты** `TestVendorFilesMatchEngineSRI` (sha384 каждого встроенного файла = SRI-константе из `newproject/project/support.js`, разобранной регуляркой — тест упадёт, если движок обновят на другую версию), `TestVendorServedImmutable`, `TestBoardHTMLHasResourcesBeforeEngine` (в отданном HTML `window.__resources` стоит раньше `<script src="./support.js">`).
- [ ] **Step 2:** запустить → FAIL.
- [ ] **Step 3:** `go:embed vendor/*.js`; отдача с `immutable` и gzip; инъекция в начало `<head>` (если `<head>` нет — в начало документа).
- [ ] **Step 4:** `nice go test ./internal/design` → PASS.
- [ ] **Step 5: Commit** `feat(design): boards take React and Babel from the runtime, not unpkg (TCK-3177)`

### Task 3: Замер загрузки доски

**Files:**
- Create: `web/scripts/board-load.mjs`
- Modify: `docs/design-pages.md` (раздел «Speed» — как мерить, цифры до/после)

**Interfaces:**
- Produces: `node web/scripts/board-load.mjs <url> [--runs 3]` → строки `cold <ms> warm <ms> requests <n> bytes <n>`; «видно» = во фрейме доски (включая вложенные iframe) больше 300 элементов.

- [ ] **Step 1:** написать скрипт (Playwright headless; два захода в одном контексте — холодный и тёплый).
- [ ] **Step 2:** прогнать на standalone-рантайме с копией `ticksly-admin` до Task 1–2 (checkout `gl/main`) и после; записать цифры в доку. Критерий: тёплый заход ≤ 2 с, загружено при тёплом ≤ 300 КБ, холодный — без повторной загрузки одного бандла.
- [ ] **Step 3: Commit** `docs(design): how to measure a board's load, numbers before and after (TCK-3177)`

### Task 4: Переход между страницами внутри открытого слота

**Files:**
- Modify: `web/app/next/bindings/designly-site.tsx` (эффект открытия слота, `slotKey` ~:160)
- Test: `web/app/next/bindings/designly-site.test.tsx` (создать, если нет)

**Interfaces:**
- Consumes: существующие `openPreview(machine, target, slot, path)`, `boardHref(id, path)`.
- Produces: слот открывается один раз на `(machine, port)`; смена страницы меняет `src` iframe на `${slotOrigin}${boardHref(id, path)}` без нового `openPreview`; `reloadKey` и ответ 401 слота (истёкшая кука) ведут к новому `openPreview`.

- [ ] **Step 1: Тесты** `opens the slot once for two pages` (две страницы → `openPreview` вызван 1 раз), `reopens the slot when the frame reports an expired slot` (сообщение моста/ошибка загрузки → второй вызов, страница видна), `reload asks for a fresh slot`.
- [ ] **Step 2:** `cd web && nice pnpm vitest run app/next/bindings/designly-site.test.tsx` → FAIL.
- [ ] **Step 3:** реализовать.
- [ ] **Step 4:** тест → PASS.
- [ ] **Step 5: Commit** `perf(web): switching a design's page stays in the open preview slot (TCK-3177)`

### Task 5: Мгновенный первый кадр и живые соседние страницы

**Files:**
- Modify: `web/app/next/features/designly/site-view.tsx` (iframe ~:1216), `web/app/next/features/designly/site-load.ts`, `use-site-load.ts`
- Test: `web/app/next/features/designly/site-view.test.tsx`

**Interfaces:**
- Consumes: `thumbPath(...)` из `next/features/designly/api.ts` (снимок доски).
- Produces: до события `load` фрейма поверх показывается снимок страницы под `blur`, проявление opacity/transform за 240 мс; последние 3 открытые страницы остаются смонтированными скрытыми фреймами (назад/вперёд — мгновенно); скелет только если снимка нет и прошло 150 мс.

- [ ] **Step 1: Тесты** `shows the page's snapshot until the frame loads`, `keeps the last three pages mounted and hidden`, `no skeleton in the first 150 ms`.
- [ ] **Step 2:** запустить → FAIL. **Step 3:** реализовать (классы в CSS-файле фичи, не inline). **Step 4:** PASS.
- [ ] **Step 5: Commit** `perf(web): a design page opens on its last snapshot, visited pages stay warm (TCK-3177)`

### Task 6: Метрика «доска видна» и порт тестов

**Files:**
- Modify: `internal/design/texts/client.js` (инъекция библиотеки в доску), `web/app/next/features/designly/site-view.tsx` (приём сообщения), `web/e2e/runtime.ts` (`RUNTIME_DESIGN_LIBRARY_PORT=0`)
- Test: `internal/design/server_test.go` (client.js содержит отправку), `web/app/next/features/designly/site-view.test.tsx`

**Interfaces:**
- Produces: `client.js` шлёт родителю `postMessage({type: 'hx-board-visible', ms, board}, '*')` один раз, когда в `#dc-root` (или во вложенном фрейме того же origin) больше 300 элементов; веб пишет событие `design.board_visible {ms, project, board, warm}` существующим клиентом телеметрии веба (найти по `telemetry` в `web/app/next`).
- e2e-рантайм поднимает библиотеку на свободном порту: `RUNTIME_DESIGN_LIBRARY_PORT=0`.

- [ ] **Step 1: Тесты** `client script reports board visible once`, `site view records board_visible with warm flag`, проверка env в `web/e2e/runtime.ts`.
- [ ] **Step 2–4:** FAIL → реализовать → PASS.
- [ ] **Step 5: Commit** `feat(design): boards report when they become visible; e2e runtimes take a free library port (TCK-3177)`

---

## Этап 1 — дизайн из чата

### Task 7: Создание проекта без нового диалога и `harnessly design info`

**Files:**
- Modify: `internal/design/routes.go` (`API.Create` ~:531), `internal/design/create.go`
- Modify: `internal/hlcli/design.go` (новые подкоманды `new`, `info`)
- Test: `internal/design/create_test.go`, `internal/hlcli/design_test.go`

**Interfaces:**
- `POST` того же маршрута `Create` принимает `{title, brief?, kind?: "site"|"slides", conversation?: string}`. С `conversation` диалог **не** запускается: ответ `201 {id, title, path, release, skill}`; `brief` необязателен. Без `conversation` — поведение как сейчас.
- Повторный вызов с тем же `requestId` (новое поле, UUID от веба) в течение 10 минут возвращает уже созданный проект, второй не создаётся.
- `harnessly design new --title T [--kind site|slides] [--json]` → тот же ответ; `harnessly design info <project> [--json]` → `{id, title, path, release, skill, pages: [{id, title, file, route}]}`; ошибки — код 1 и текст.

- [ ] **Step 1: Тесты** `TestCreateForConversationStartsNoDialog`, `TestCreateSameRequestIdReturnsSameProject`, `TestCreateKindSlides` (в `meta/project.json` вид проекта), CLI: `design new --json`, `design info` по id, файлу и названию, неизвестный проект → код 1.
- [ ] **Step 2–4:** FAIL → реализовать → PASS (`nice go test ./internal/design ./internal/hlcli`).
- [ ] **Step 5: Commit** `feat(design): create a project for an open conversation; harnessly design new and info (TCK-3177)`

### Task 8: Навык `harnessly:design`

**Files:**
- Create: `skills/local/design/SKILL.md` (наш, не vendored; `skills/embed.go` — включить `local/`)
- Modify: `internal/agentskills/agentskills.go` (`Options.skills()` ~:85 — запись `{"design", "local/design", true}`), `MANIFEST.sha256` / проверка `sync.sh` не трогает `local/`
- Test: `internal/agentskills/agentskills_test.go`

**Interfaces:**
- Claude: `/harnessly:design <project-id> <бриф>`; Codex: `$harnessly:design`.
- Содержание навыка (кратко, по-английски, как соседние): прочитать `harnessly design info <id> --json`; работать только в `path` проекта; правила формата брать из папки `skill` выпуска (если `null` — из `project/CLAUDE.md` шаблона); страницы — только `harnessly design page create|rename|remove`; `canvas.json` не править; после правки — `harnessly design check <id>` если есть, иначе открыть доску в панели `harnessly open`; на claude.ai ничего не публиковать.

- [ ] **Step 1: Тест** `TestProvisionInstallsDesignSkill` (после `Provision` есть `agent-skills/claude/skills/design/SKILL.md` и Codex-копия; `RUNTIME_AGENT_SKILLS=off` — нет).
- [ ] **Step 2–4:** FAIL → реализовать → PASS.
- [ ] **Step 5: Commit** `feat(skills): harnessly:design — fill a Sinopia Studio project by its id (TCK-3177)`

### Task 9: «Sinopia Studio» в меню «+» и отправка в чат

**Files:**
- Modify: `web/app/next/features/composer/plus-menu.tsx` (новый пункт), `web/app/next/features/composer/composer.tsx`
- Create: `web/app/next/features/composer/design-picker.tsx` (выбор «Новый / существующий», вид «Сайт / Слайды», название), `web/app/next/features/designly/create.ts` (`createForConversation`)
- Modify: словари `next.plus.*`, `next.design.*` (ru/en)
- Test: `web/app/next/features/composer/design-picker.test.tsx`, `plus-menu.test.tsx`

**Interfaces:**
- Consumes: маршрут `Create` из Task 7.
- Produces: `createForConversation(machine, conv, {title, kind, requestId}) → Promise<{id, path, title}>`; после ответа в поле ввода (или сразу в чат, если поле пустое и пользователь нажал «Создать») уходит текст:
  ```
  /harnessly:design <id> <бриф из поля>
  Проект: <path>
  ```
  для Codex — `$harnessly:design`; вторая строка с путём нужна на случай, если навыка у агента нет (Review Focus 3).
- Ошибка отправки после успешного создания → карточка в поле «Проект создан, сообщение не ушло · Повторить», повтор шлёт тот же текст с тем же `id` (Review Focus 4).

- [ ] **Step 1: Тесты** `plus menu lists Sinopia Studio`, `creating sends the skill line with the project path`, `codex gets the $ form`, `a failed send keeps the project and retries with the same id`, `the create button is pessimistic (disabled until the runtime answers)`.
- [ ] **Step 2–4:** FAIL → реализовать → PASS.
- [ ] **Step 5: Commit** `feat(web): Sinopia Studio in the composer's + menu creates the project and hands it to the agent (TCK-3177)`

### Task 10: Карточка проекта в ленте по состоянию рантайма

**Files:**
- Create: `web/app/next/features/designly/design-card.tsx`
- Modify: рендер пользовательского сообщения в ленте (найти компонент сообщения в `web/app/next/features/chat/`) — сообщение, чья первая строка `/harnessly:design <id>` или `$harnessly:design <id>`, рисуется карточкой
- Modify: `internal/design/check_routes.go` / маршрут библиотеки — в ответе проекта поле `lastCheck {at, ok, problems}` (если ещё нет)
- Test: `web/app/next/features/designly/design-card.test.tsx`

**Interfaces:**
- Карточка берёт данные из `fetchLibrary(machine)` по `id`: название, число страниц, снимок первой страницы, агенты проекта (уже есть в ответе библиотеки: работает / ждёт / закончил), `lastCheck`.
- Состояния: «Рисую» (агент этого чата работает), «Готово · N страниц» (агент закончил, проверка ок), «Агент не закончил · Продолжить» (агент закончил, а страниц 0 или проверка упала; «Продолжить» кладёт в поле `/harnessly:design <id> продолжи`), «Проект не найден» (удалён). Клик — открыть проект в панели.
- Текст агента карточку не меняет: только состояние рантайма.

- [ ] **Step 1: Тесты** на каждое состояние и на то, что текст «Готово» в ответе агента при 0 страниц даёт «Агент не закончил».
- [ ] **Step 2–4:** FAIL → реализовать → PASS.
- [ ] **Step 5: Commit** `feat(web): the design card in a chat shows what the runtime sees, not what the agent says (TCK-3177)`

### Task 11: Имя Sinopia Studio в интерфейсе

**Files:**
- Modify: словари веба (все строки «Claude Design», «Designly», «Дизайн-библиотека» в пользовательском тексте), `internal/design/routes.go` (уведомление `Title: "Claude Design"` ~:525), страница сервера библиотеки (`<h1>Claude Design</h1>` в `server.go`), `docs/integrations.md`, `README.md` (упоминания раздела)
- Test: `web/app/next/i18n` тест на отсутствие «Claude Design» в словарях; Go-тест текста уведомления

- [ ] **Step 1:** тест `no user-facing text says Claude Design or Designly` (словари ru/en) → FAIL.
- [ ] **Step 2:** заменить тексты; идентификаторы, ключи словарей, маршруты, CSS-классы не трогать.
- [ ] **Step 3:** `cd web && nice pnpm vitest run` и `nice go test ./...` → PASS.
- [ ] **Step 4: Commit** `feat: the design section is called Sinopia Studio (TCK-3177)`

---

## Выпуск этапов 0–1

- [ ] `nice go test ./...`, `cd web && nice pnpm lint && nice pnpm vitest run && nice pnpm build` — зелёные.
- [ ] Замер Task 3 на standalone-рантайме: цифры в доке и в комментарии TCK-3177.
- [ ] MR в `gl` main (ветка `agent/tck-3177-sinopia`), CHANGELOG. Перед мержем — свериться с соседним выпуском TCK-3156 (параллельная сессия катит 0.15.21): не обгонять чужой незавершённый выпуск, ребейз на свежий `gl/main`.
- [ ] Выкат по процессу harnessly (тег → CI → ручная джоба рантаймов → мост шлюза). Перед прод-джобой — одна строка Сергею: «Качу на прод harnessly <версия>: …».
- [ ] Проверка на проде: доска ticksly-admin в Sinopia Studio, событие `design.board_visible` медиана ≤ 2 с; «+» → Sinopia Studio в обычном чате создаёт проект и карточку.

## Дорожная карта следующих планов

Каждый этап — свой план того же формата, пишется, когда предыдущий выпущен.

| Этап | План | Репозитории |
|---|---|---|
| 2. Владелец, видимость, запросы, роли, временный доступ | `…-stage-2-access.md` | harnessly (рантайм, веб), llm-platform-hl (шлюз, ingest Postgres: `project_members`, `access_requests`, `access_log`), design-sync (фильтр раздачи по видимости) |
| 3. Ссылка наружу | `…-stage-3-share.md` | design-sync → сервис в кластере (снимки в S3), k8s-infra (бакет Selectel, домен просмотра, CDN), harnessly web (просмотрщик) |
| 4. Комментарии гостей и разбор у владельца | `…-stage-4-comments.md` | llm-platform-hl (`doc_threads` → `kind='design'`, гостевые авторы), просмотрщик, harnessly web (вкладка «Комментарии»), пул рендера |
| 5. Облако и Enterprise | `…-stage-5-cloud.md` | сервис прототипов в k8s (Postgres+S3), Keycloak SSO, RLS, журнал, политики |
| 6. Холст | `…-stage-6-canvas.md` | harnessly web, рантайм (варианты, параллельные агенты) |
