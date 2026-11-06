# Этап 1: три починки настройщика машины — план

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** правка скрипта из чужого репозитория доезжает до машин сама; клон идёт в пустую папку проекта; `env-seed` не стирает подсказки.

**Architecture:** две правки рантайма (`internal/envsetup`) и одна хаба (`internal/hub/envseed`). Отдельный MR, катится сразу; этапы 2–6 спеки — свои планы.

**Tech Stack:** Go, тесты `go test` с подменой команд (`fixture.handle` в `runner_test.go`).

**Spec:** `docs/superpowers/specs/2026-11-06-base-package-and-groups-design.md`, раздел «5. Починки».

## Global Constraints

- Команды настройщика — через `ex.quiet`/`ex.runLogged` с `ex.baseEnv()` (под `nice`, без секретов в аргументах).
- Сеть только https/ssh (`gitURLOK`); проверка головы — `loginTimeout`.
- Сообщения шагов — по-русски, одной строкой, как соседние.
- Коммиты: `тип(область): описание (HRN-667)`, сообщение через `-m`.
- Слияние через очередь (`glab mr merge N --auto-merge`), без squash.

## Review Focus

1. Ветка чужого репозитория недоступна (сеть, 404) — запуск не начинается, машина не «дёргается» каждые 30 с (проверка не чаще `retryEvery`).
2. Скрипт `rerun: once` из чужого репозитория — после нового коммита выполняется снова, без нового коммита — нет.
3. Папка проекта с `.ticksly` и **файлом** человека — не трогаем, ошибка «уже есть, но это не клон» остаётся.
4. Клон в пустую папку упал на середине — папка остаётся как была (только `.ticksly`), временная папка удалена.
5. `env-seed` с пустой подсказкой у нового пункта — пункт создаётся без подсказки (поведение создания не меняется).

---

### Task 1: голова скрипта из чужого репозитория

**Files:**
- Modify: `internal/hubproto/envsetup.go:122` — `EnvSetupState`
- Create: `internal/envsetup/heads.go`
- Modify: `internal/envsetup/runner.go:87` (условие в `Tick`), `internal/envsetup/steps.go` (`locateCache`, хеш `once` в `script`)
- Test: `internal/envsetup/heads_test.go`

**Interfaces:**
- Produces: `EnvSetupState.Heads map[string]string \`json:"heads,omitempty"\`` (id пункта → коммит, с которым скрипт выполнился) и `HeadsAt int64 \`json:"headsAt,omitempty"\`` (когда последний раз сверяли).
- Produces: `func (r *Runner) headsMoved(ctx context.Context, st *hubproto.EnvSetupState, items []hubproto.EnvItem) bool` — только для `script` с `repoUrl` (как `locateCache`: `from` пусто или `repo`, `repo` пусто); не чаще `retryEvery` от `st.HeadsAt` (обновляет и пишет `HeadsAt`); `git ls-remote -- <repoUrl> refs/heads/<branch>` (пустая ветка → `HEAD`); ошибка или пустой ответ → `false`; `true`, если хоть один коммит ≠ `st.Heads[id]` и `st.Heads[id]` не пуст.
- Produces: `execution.heads map[string]string` — после успешного `locateCache` записывает `git -C <dir> rev-parse HEAD`; по концу запуска сливается в `st.Heads`.

- [ ] **Step 1: тесты** в `heads_test.go`:
  - `TestRepoScriptRunsAgainWhenItsBranchMoves`: список со скриптом `{"from":"repo","repoUrl":"https://gitlab.com/acme/tools.git","branch":"main","path":"ci/go.sh","rerun":"once"}`; `rev-parse` отвечает `aaa`, `ls-remote` — `aaa\trefs/heads/main`. Tick → 1 запуск. Часы +31 мин, Tick → запусков всё ещё 1. `ls-remote`/`rev-parse` → `bbb`, часы +31 мин, Tick → 2 запуска, второй — `apply`, шаг скрипта `ok` (не `skipped «уже выполнен»`).
  - `TestHeadsAreNotCheckedMoreOftenThanHalfAnHour`: после первого запуска два Tick подряд без сдвига часов → вызовов `ls-remote` 0; +31 мин → 1.
  - `TestUnreachableBranchStartsNothing`: `ls-remote` выходит с 128 → запусков 1, `HeadsAt` обновлён.
- [ ] **Step 2:** `go test ./internal/envsetup -run 'Heads|RepoScriptRuns|Unreachable'` → FAIL (нет `Heads`).
- [ ] **Step 3:** поля в `EnvSetupState`; `heads.go` с `headsMoved`; в `Tick` условие пропуска дополняется `&& !r.headsMoved(ctx, &st, setupItems(h.Items))`; в `locateCache` после успешного clone/pull — `rev-parse` в `ex.heads`; в `script` для `once` хеш = `hashOf(it.Source)` + `"@" + ex.heads[id]`, когда голова известна; при записи состояния — `st.Heads[id] = ex.heads[id]`.
- [ ] **Step 4:** `go test ./internal/envsetup` → PASS (старые тесты тоже: `TestOnceLedgerAndChangedSource`, `TestFromRepoWithAnAddressUsesTheCacheClone`).
- [ ] **Step 5:** коммит `fix(envsetup): скрипт из чужого репозитория перезапускается после нового коммита (HRN-667)`.

### Task 2: клон в пустую папку проекта

**Files:**
- Modify: `internal/envsetup/steps.go:256-270` (ветка `default` шага репозитория)
- Test: `internal/envsetup/runner_test.go` — новый тест рядом с `TestRepositories`

**Interfaces:**
- Produces: `func onlyMarkers(dir string) bool` — в папке нет ничего, кроме `.ticksly`, `.harnessly` и пустых папок (рекурсивно; файл где угодно, кроме этих двух, → `false`).
- Produces: `func (ex *execution) cloneInto(i int, src source, dir string)` — `git clone [--branch b] -- <url> <dir>.harnessly-clone-<ms>` рядом, затем перенос всех записей временной папки в `dir` (`os.Rename`; существующие `.ticksly`/`.harnessly` не трогаются), удаление временной; успех → `done(EnvOK, "склонирован в "+dir)`; сбой clone или переноса → `fail("git clone не удался…")`, временная удалена, `dir` как был.

- [ ] **Step 1: тесты**:
  - `TestRepoClonesIntoAnEmptyProjectFolder`: `~/ticksly/loki` с `.ticksly/` внутри; `remote get-url` выходит с 128; clone пишет `README` и `.git/` во временную папку. Шаг `ok`, в `loki` есть `README`, `.git`, `.ticksly`; временной папки нет.
  - `TestProjectFolderWithAFileIsNotTouched`: то же, но в `loki/notes.txt` → шаг `error` «уже есть, но это не клон репозитория», clone не вызывался.
  - `TestFailedCloneLeavesTheFolderAsItWas`: clone выходит с 128 → шаг `error`, в `loki` только `.ticksly`, временной папки нет.
- [ ] **Step 2:** `go test ./internal/envsetup -run 'EmptyProject|WithAFile|FailedClone'` → FAIL.
- [ ] **Step 3:** в ветке `default`: если `remote get-url` не дал адреса и `onlyMarkers(ex.hostPath(dir))` — `ex.cloneInto(i, src, dir)` вместо `fail`; перед clone — `ex.lowDisk(ex.r.Home)`, как у обычного клона.
- [ ] **Step 4:** `go test ./internal/envsetup` → PASS.
- [ ] **Step 5:** коммит `fix(envsetup): клон в пустую папку проекта (HRN-667)`.

### Task 3: `env-seed` не стирает подсказку

**Files:**
- Modify: `internal/hub/envseed/envseed.go:263`
- Modify: `docs/hub/environment.md` — строка про `hint` в описании сида: «пустая подсказка в файле не меняет сохранённую»
- Test: тест сида рядом (`internal/hub/envseed/*_test.go`)

- [ ] **Step 1: тест** `TestSeedWithoutHintKeepsTheStoredOne`: сид с `hint: "Витрина"` → у пункта подсказка «Витрина»; тот же сид без `hint` → «Витрина», в отчёте сида пункт не «changed»; сид с `hint: "Новая"` → «Новая».
- [ ] **Step 2:** `go test ./internal/hub/envseed -run SeedWithoutHint` → FAIL.
- [ ] **Step 3:** условие `c.Hint != hint` → `hint != "" && c.Hint != hint`.
- [ ] **Step 4:** `go test ./internal/hub/envseed` → PASS.
- [ ] **Step 5:** коммит `fix(envseed): пустая подсказка в сиде не стирает сохранённую (HRN-667)`.

### Task 4: выпуск и проверка на машинах

- [ ] `go vet ./internal/envsetup ./internal/hub/envseed`; push, MR, `glab mr merge N --auto-merge`.
- [ ] После выката: в `~/work/ticksly-env/from-machine.yaml` вернуть подсказки пунктов, залить `hub env-seed --file` в под ticksly-hub.
- [ ] Через ≤ 30 мин после выката рантайма: запуск runner-2-roman — `loki-backend` `ok`; у всех машин организации последний запуск `ok` (`~/work/ticksly-env/runs.pg`).
