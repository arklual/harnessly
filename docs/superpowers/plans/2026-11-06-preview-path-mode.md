# Превью по пути (HRN-782) — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use `- [ ]`.

**Goal:** превью правой панели открывает локальные серверы машины по адресу `<appBase>/__pv/<slot>/…` на origin страницы рантайма, без отдельных хостов и портов.

**Architecture:** слот в режиме `path` не имеет слушателя: главный обработчик рантайма снимает префикс и отдаёт запрос в существующий `slotHandler`. «Origin» слота = `app + appBase + "/__pv/<n>"` (строка с путём, как уже у соседей `…/__tk/p/<port>`), поэтому существующий `rewriteLocalOrigins` и claim работают без изменений. Изоляция — CSP `sandbox` без `allow-same-origin`. Корневые пути переписывает сервер (HTML/CSS/JS), рантайм-адреса — мост.

**Tech Stack:** Go (cmd/runtime, internal/preview, internal/hub), TypeScript (web/app/lib/hl-preview bridge, pane).

**Spec:** `docs/superpowers/specs/2026-11-05-preview-path-mode-design.md`

## Global Constraints

- Префикс: `<appBase>/__pv/<slot>`; в режиме `path` слоты только 1–6 (`target.Kind == "url"` → 400 `invalid slot`).
- `RUNTIME_PREVIEW_MODE=auto|ports|origins|path`, по умолчанию `auto`.
- CSP ответов слота: `sandbox allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads allow-pointer-lock` + существующий `frame-ancestors`.
- Ответы слота: `Referrer-Policy: no-referrer`, `Access-Control-Allow-Origin: null`, `Access-Control-Allow-Credentials: true`, `Vary: Origin`.
- Кука слота: `Path=<prefix>/`, `Secure; SameSite=None; Partitioned` (на loopback без `Partitioned`, как сейчас).
- Куки цели: `Path=<prefix>/`, `SameSite=None; Secure`.
- Сессия рантайма и `__Host-` хаба не меняются.

## Review Focus

1. Fetch из превью на `/api/...` и upgrade `/ws` рантайма с `Origin: null` → 403 (Task 1 тест `TestPathGuardRefusesOpaque`).
2. `/__pv/7/…` и `open` со слотом 7 в режиме path → отказ (Task 1 `TestPathModeRefusesURLSlots`).
3. `<base href="/">` у Angular и `src="/@vite/client"` у Vite получают префикс; `//cdn/x` и `/__pv/...` не трогаются дважды (Task 2 `TestHTMLRootPaths`).
4. Перезагрузка фрейма на путь без префикса (`Sec-Fetch-Dest: iframe`, cross-site) получает страницу-возврат, а не страницу рантайма (Task 4 `TestPreviewReloadNavigation`).
5. Хаб пропускает `/m/<id>/__pv/` без своей сессии, а остальные пути машины по-прежнему требуют сессию (Task 5 `TestHubPassesPreviewPath`).

---

### Task 1: режим `path` в слотах рантайма

**Files:** Modify `cmd/runtime/preview_slots.go`, `cmd/runtime/main.go`; Test `cmd/runtime/preview_path_test.go`.

**Interfaces — Produces:**
- `previewMode() string` — значение `RUNTIME_PREVIEW_MODE`.
- `(*previewSlots).pathMode bool`; `newPathSlots() *previewSlots` (без слушателей, `ports == nil`).
- `(*previewSlots).pathPrefix(slot int) string` → `appBase() + "/__pv/" + n`.
- `(*previewSlots).mount(next http.Handler) http.Handler`: `<appBase>/__pv/<n>/…` → `slotHandler(n)` со снятым префиксом (`r.URL.Path`, `RequestURI`); иначе `guard` → next.
- `slotOrigin` в path: `app.Scheme+"://"+app.Host+pathPrefix(slot)`; `ownOrigin` тоже.
- `guard` в path: 403 на `Origin: null` и на `Sec-Fetch-Site: cross-site` (кроме навигации документа, Task 4).

- [ ] Тесты: `TestPathOpenReturnsPrefixedEnter` (open → `enterUrl` = `https://h/agents/__pv/1/__tk/enter?t=…`), `TestPathEnterSetsScopedCookie` (Set-Cookie `Path=/agents/__pv/1/`, `SameSite=None`, `Secure`), `TestPathForwardStripsPrefix` (запрос `/agents/__pv/1/x?y` доходит до прокси как `/x?y`), `TestPathGuardRefusesOpaque`, `TestPathModeRefusesURLSlots`, `TestModeAuto` (public origins → origins; http loopback со слушателями → ports; https без origins → path).
- [ ] Реализация; ответы слота в path получают CSP sandbox, Referrer-Policy, CORS (в `slotWriter.fix`), OPTIONS-preflight без цели отвечает 204 сам.
- [ ] `go test ./cmd/runtime/ -run 'Path|ModeAuto|Preview'` — PASS. Commit `feat(preview): режим превью по пути на origin рантайма (HRN-782)`.

### Task 2: переписывание корневых путей сервером

**Files:** Modify `internal/preview/claim.go` (поле `PathPrefix string`, claim `pathPrefix`), `internal/preview/proxy.go` (главный порт получает `basePath = PathPrefix`), `internal/preview/rewrite.go`; Create `internal/preview/rootpaths.go`; Test `internal/preview/rootpaths_test.go`.

**Interfaces — Produces:** `newRootPathRewriter(w io.Writer, kind string, prefix string) io.WriteCloser` (kind: `html` | `css`); JS — существующий `newModuleRewriter(w, prefix)`, теперь и для главного порта при `PathPrefix != ""`. `prefixSetCookie` получает `path string`: при непустом — `Path=<prefix>/…` (исходный Path цели дописывается к префиксу), `SameSite=None; Secure`.

- [ ] Тесты `TestHTMLRootPaths` (атрибуты `src href action poster srcset content`, `<base href>`; не трогает `//x`, `http:`, относительные и уже префиксные), `TestCSSRootPaths` (`url(/a.png)`, `url("/a")`, `@import "/x.css"`), стриминг по чанкам (граница внутри атрибута), `TestSetCookiePathScoped`, `TestLocationKeepsPrefix`.
- [ ] Реализация потоковых переписчиков (по образцу `originRewriter`: хвост между чанками).
- [ ] `go test ./internal/preview/` — PASS. Commit.

### Task 3: мост — путь без префикса, адреса, storage, воркеры, CORS

**Files:** Modify `internal/preview` инъекция тега моста (атрибуты `data-prefix`, `data-storage` JSON), `web/app/lib/hl-preview/bridge-entry.ts`; Create `web/app/lib/hl-preview/bridge-path.ts`, `bridge-path.test.ts`; рантайм-эндпоинт `POST <prefix>/__tk/storage` и чтение в `cmd/runtime/preview_storage.go` (файл в `RUNTIME_DATA_DIR/preview-storage/<sha(sub+target)>.json`, ≤ 5 МБ).

**Interfaces — Produces:** `installPathMode(win: Window, prefix: string, storage: Record<string,string>): void` — `history.replaceState` на путь без префикса; патчи `fetch` (credentials include, префикс корневым путям своего хоста), `XMLHttpRequest.open/withCredentials`, `WebSocket`, `EventSource`, `sendBeacon`, `Worker/SharedWorker` (fetch→blob), `history.pushState/replaceState` (принимают путь без префикса), сеттеры `src/href/action` у `HTMLElement` и `setAttribute`; `localStorage` из `storage` с записью пачкой (debounce 300 мс, `sendBeacon` на `pagehide`); `sessionStorage` в памяти.

- [ ] Тесты (vitest, jsdom): `withPrefix('/api/x') === '/agents/__pv/1/api/x'`, не трогает `//x`, абсолютные чужие и уже префиксные; storage-шим: get/set/remove/clear/key/length, flush шлёт JSON; Go-тест эндпоинта storage (лимит 5 МБ → 413, чужой sub не читает).
- [ ] Реализация; `pnpm -C web exec vitest run app/lib/hl-preview/bridge-path` — PASS; `pnpm -C web build:bridge` собирается. Commit.

### Task 4: панель и перезагрузка фрейма

**Files:** Modify `web/app/lib/hl-preview-bridge-client.ts` (принимать `event.origin === 'null'` при `event.source === frame` в path), iframe в `web/app/next/bindings/browser-tab.tsx` и `preview-island.tsx` (`sandbox` без `allow-same-origin` в path), `hl-preview-client.ts` (адресная строка: путь из сообщения моста, а не из `origin`); `cmd/runtime/preview_slots.go` (страница-возврат).

- [ ] `TestPreviewReloadNavigation`: GET `/foo` с `Sec-Fetch-Dest: iframe`, `Sec-Fetch-Site: cross-site` → 200 `text/html` с `postMessage({type:'hl-preview-reload', path:'/foo'}, '*')`, без данных рантайма; панель на это делает `open` с этим путём в том же слоте (vitest на клиенте).
- [ ] Commit.

### Task 5: хаб и установщик

**Files:** `internal/hub/proxy/proxy.go` (+ тест), `internal/hub/auth/link.go` или место проверки `cross_site`; `deploy/install/install.sh`, `deploy/container/entrypoint.sh`, `docs/hub/api.md` (убрать `RUNTIME_PREVIEW_LISTEN=off` → `RUNTIME_PREVIEW_MODE=path`).

- [ ] `TestHubPassesPreviewPath`: `/m/<id>/__pv/1/x` без сессии хаба и с `Sec-Fetch-Site: cross-site` доходит до машины, ответ без перезаписи CSP; `/m/<id>/api/x` без сессии → как сейчас (401/redirect).
- [ ] Commit.

### Task 6: документация, e2e, выпуск

- [ ] `docs/deploy.md` (раздел «Превью без поддоменов (LBaaS, один адрес)»), `docs/configuration.md`, `docs/hub/architecture.md`, `docs/ru/...` зеркала, «Что нового».
- [ ] E2E по образцу `cmd/runtime/standalone_preview_e2e_test.go` в отдельном рантайме под `nice`: Vite-приложение (router, fetch `/api`, localStorage, HMR) в режиме path открывается, fetch к `/api/state` рантайма из фрейма → 403.
- [ ] `go test ./...` по затронутым пакетам, `pnpm -C web lint`, `tsc`. MR, автослияние в очередь, выпуск, выкат, экспорт на GitHub.
