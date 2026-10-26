# Handoff первым сообщением и полная история — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Новый чат всегда получает handoff своим первым CLI prompt; режим «Вся история» передаёт полный transcript файлом, а общий `Segmented` занимает только ширину содержимого.

**Architecture:** Длинный handoff не помещается в существующий carry-лимит 20 000 UTF-16 units и поэтому выпадает в очередь. Для полной истории runtime потоково снимает JSONL в приватный artifact; для длинных excerpt/note сохраняет одобренный текст тем же способом. В CLI уходит короткий `<handoff>` bootstrap с путём к artifact, поэтому существующий `Box.Carry` гарантированно ставит его первым. Полная история не проходит через браузер, argv или `feed.Whole`.

**Tech Stack:** Go 1.26, React 19, TypeScript 6, Vitest, Playwright, существующие `internal/convo`, `internal/handoff`, `internal/wire`, `web/app/next`.

**Spec:** TCK-3190; запрос пользователя 26.10.2026: handoff обязательно первым сообщением, выбор всей истории, серый фон переключателя по содержимому во всех использованиях. Реальный transcript исходного чата — 292 МиБ, поэтому литеральная вставка всей истории в prompt не допускается.

## Global Constraints

- Не поднимать `MaxCarriedText` и не отправлять большой текст через `$(cat …)` в argv.
- Полный transcript копировать потоково с ограниченной памятью; artifact `0600`, каталоги `0700`, путь выбирает только сервер.
- История — полный JSONL всех поддерживаемых источников (Claude/Codex; Kimi/GLM через Claude, Grok через Codex), без выборки последних ходов.
- Handoff нельзя запускать как обычное queued/steer-сообщение: если его не удалось carry первым, создание отклоняется.
- Не менять поведение обычного создания чата. Сообщения пользователя, в том числе `now`/`steer`, не могут обогнать handoff.
- UI без inline-стилей и нативных `<select>`; loading `null`, не `[]`; русские подписи, английские переводы.
- Тесты сначала красные, затем зелёные. E2E только в изолированном рантайме и под `nice`.
- Не исправлять посторонний baseline `internal/hooksetup/TestStatusHookScriptPosts` (падает и на main). Коммиты, push и MR только по отдельной просьбе пользователя.

## Review Focus

- Активно дописываемый JSONL: snapshot сохраняет все complete-записи, включая середину, и отбрасывает только незавершённый хвост — тест Task 1.
- Чужой/поддельный artifact ID и path traversal: runtime отказывает, браузер не задаёт путь — тесты Tasks 1–2.
- Excerpt/note больше 20 000 и немедленный `steer`: bootstrap остаётся первым — тест Task 2.
- Ошибка запуска и retry: artifact не теряется, handoff остаётся первым — тест Task 2.
- Мобильный plan-approval intentionally full-width после общего CSS-фикса — Playwright Task 4.

---

### Task 1: Полная история как приватный artifact и протокол `history`

**Files:**
- Create: `internal/handoff/artifact.go`, `internal/handoff/artifact_test.go`
- Modify: `internal/handoff/handoff.go`, `internal/wire/types.go`, `internal/wire/validate.go`, `internal/wire/schema/frames.json`
- Modify: `web/app/next/protocol/v2.ts`, `web/app/next/protocol/v2.test.ts`
- Test: `internal/wire/testdata/` — fixtures для history draft/command

**Interfaces:**
- Produces: `HandoffHistory`, `DraftHistory`, `ViaHistory` со значением `history`.
- Produces: `HandoffArtifact { id: string; bytes: int64 }`; в draft `artifact?: HandoffArtifact`, в `ConversationHandoffCmd` — `artifactId?: string`.
- Produces: `ArtifactStore.Snapshot(sourceID, transcriptPath, targetID) (HandoffArtifact, error)` для черновика и `Claim(sourceID, artifactID, targetID) (path string, bytes int64, err error)` для отправки; approved excerpt/note сохраняются через `PutText(targetID, text)`.
- `history` draft/command не содержат text; excerpt/note по-прежнему требуют text. Клиент никогда не передаёт filesystem path.

- [ ] **Step 1: Написать failing tests artifact store.** Проверить early/middle/final записи byte-for-byte, source >20 000, активный trailing partial, отсутствие complete-записей, bounded stream, `0600`/`0700`, атомарный rename, одноразовый claim, wrong source/ID/traversal, удаление stale drafts через 24 часа и сохранение claimed.
- [ ] **Step 2: Запустить `go test ./internal/handoff -run 'Artifact|Snapshot|Claim'` и увидеть ожидаемый FAIL из-за отсутствия store.**
- [ ] **Step 3: Реализовать store.** Корень `<DataDir>/v2/handoffs/{drafts,claimed}`; source/artifact IDs связываются каталогами, не клиентскими путями. Snapshot фиксирует размер source, копирует prefix через буфер, запоминает последний newline, обрезает только незавершённый хвост, закрывает и атомарно переименовывает. Stale drafts чистятся при создании store и новом snapshot; claimed не имеют draft TTL.
- [ ] **Step 4: Добавить protocol failing tests/fixtures для `history`, artifact metadata и mode-specific validation; затем enums/DTO/decoders в Go и TypeScript.** Для history требуется artifact и запрещён text, для остальных режимов наоборот.
- [ ] **Step 5: Запустить `go test ./internal/handoff ./internal/wire` и `pnpm vitest run app/next/protocol/v2.test.ts`; добиться PASS.**

### Task 2: Handoff всегда первый prompt, включая длинные excerpt/note

**Files:**
- Modify: `internal/convo/fork.go`, `internal/convo/runtime.go`, `internal/convo/fork_test.go`, `internal/convo/profiles_test.go`
- Modify: `internal/convo` deps/store wiring и `cmd/runtime/v2_live.go`, `cmd/runtime/v2_handoff.go`
- Test: `cmd/runtime/v2_handoff_test.go`, соседний launch-retry тест в `internal/convo/convo_test.go`

**Interfaces:**
- Consumes: artifact API и `history` DTO из Task 1.
- Produces: `Runtime.History(id) (wire.HandoffDraft, error)` — snapshot без agent session и без загрузки transcript в память.
- Produces: `openConv(..., requireCarry bool)`; старое поведение сохраняется через `false`, handoff вызывает `true`.
- Produces: короткий `handoff.Bootstrap(...)`, содержащий mode, absolute artifact path и инструкцию читать файл частями; сам текст history/длинного handoff в prompt не встраивается.

- [ ] **Step 1: Написать failing runtime tests.** History >90 000 символов возвращает metadata-only draft; handoff создаёт `LaunchRequest.First` короче carry-лимита, а artifact содержит пропущенную середину. Отдельно excerpt и note >20 000 используют artifact bootstrap.
- [ ] **Step 2: Добавить ordering tests.** Сразу после создания отправить `ModeNow` и `ModeSteer`: ни одно pane typing не происходит раньше handoff, обычное сообщение не становится `req.First`. Повторить для Claude, Codex, Kimi, GLM и Grok в `profiles_test.go`.
- [ ] **Step 3: Добавить failure tests.** При невозможном carry handoff отклоняется без `Launcher.Launch`; при failed launch artifact остаётся, uncarry ставит handoff первым, retry снова carry, чужое сообщение не обгоняет. Draft history не требует agent session и не вызывает note writer.
- [ ] **Step 4: Запустить тесты и подтвердить FAIL на текущем queued fallback >20 000 и отсутствии history.**
- [ ] **Step 5: Реализовать минимальный путь.** Draft history создаёт snapshot в 200-секундном draft budget; при send claim переводит его в claimed нового conversation. Excerpt/note выше carry-лимита сохраняются через `PutText`. Bootstrap всегда помещается в carry. Handoff использует `requireCarry=true`; refused creation удаляет только непринятый artifact, а launch failure оставляет claimed artifact для retry.
- [ ] **Step 6: Запустить `go test ./internal/convo ./internal/handoff ./internal/wire ./cmd/runtime` и добиться PASS.**

### Task 3: Режим «Вся история» в диалоге и карточке

**Files:**
- Modify: `web/app/next/features/chat/handoff-sheet.tsx`, `handoff.ts`, `handoff-card.tsx`, `handoff.test.ts`
- Modify: `web/app/next/bindings/chat-handoff.tsx`, `web/app/next/commands/index.ts`, `web/app/next/commands/pages.ts`
- Modify: `web/app/next/locales/{ru,en}/next-chat.json`, `web/app/next/dev/chat-gallery.tsx`, `internal/wire/wirefake/handoff.go`
- Test: новый `web/app/next/features/chat/handoff-sheet.test.tsx`

**Interfaces:**
- Consumes: history draft `{ mode, artifact: { id, bytes } }` и command `{ mode: 'history', artifactId }` без text.
- `SHEET_MODE` и `BLOCK_MODE` дополняются `history`; `onSend` получает также optional artifact ID.
- History показывает размер файла и объяснение, не textarea и не transcript body.

- [ ] **Step 1: Написать failing UI tests.** В списке три режима; history не вызывает note writer, не показывает textarea, показывает byte metadata, отправляет только artifact ID; excerpt/note остаются редактируемыми. Parser/card принимает `mode="history"` и подпись «Вся история».
- [ ] **Step 2: Запустить новые Vitest tests и увидеть FAIL из-за отсутствия режима.**
- [ ] **Step 3: Реализовать UI без изменения merge/result.** Loading/error остаются явными; send для history разрешён только при готовом artifact; повторный выбор режима не копирует историю заново в рамках открытого sheet.
- [ ] **Step 4: Обновить wirefake и gallery, чтобы все режимы были доступны в разработке.**
- [ ] **Step 5: Запустить handoff/sheet/protocol Vitest files и добиться PASS.**

### Task 4: Общий Segmented по содержимому и сквозная проверка

**Files:**
- Modify: `web/app/next/styles/ui.css`, `web/app/next/styles/questions.css`
- Modify: `web/e2e/next.spec.ts` или focused spec с существующим gallery/runtime fixture
- Verify: docs/configuration при необходимости, `CHANGELOG.md` по конвенции репозитория

**Interfaces:**
- `.hx-segmented { width: fit-content; }` во всех flex-column/grid контекстах.
- Существующий mobile gate override явно сохраняет `width: 100%` и равные кнопки.

- [ ] **Step 1: Добавить failing Playwright geometry test.** В `?dev=chat&scene=handoff-sheet&chrome=0` radiogroup уже `.hx-hsheet` и приблизительно равен ширине кнопок + padding; в mobile gate переключатель по-прежнему заполняет `.hx-gate__acts`.
- [ ] **Step 2: Запустить geometry test в изолированном runtime под `nice` и увидеть FAIL на handoff.**
- [ ] **Step 3: Внести два CSS-изменения, без локальных workaround в handoff и других потребителях.**
- [ ] **Step 4: Повторить geometry test и handoff E2E: history создаётся, первый prompt fake agent — handoff bootstrap, полный artifact совпадает со source, немедленное обычное сообщение идёт следом.**
- [ ] **Step 5: Запустить финальные проверки последовательно:** `go test ./internal/handoff ./internal/convo ./internal/wire ./cmd/runtime`, handoff/protocol Vitest, `pnpm typecheck`, `pnpm build`, `gofmt -l` для изменённых Go files. Общий web suite повторить без параллельной нагрузки; заранее известные benchmark/таймауты и `hooksetup` зафиксировать отдельно, если воспроизведутся.
- [ ] **Step 6: Показать diff и результаты пользователю; коммит/push/MR не делать без отдельной просьбы.**
