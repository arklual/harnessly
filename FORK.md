# arklual/harnessly: свои патчи поверх Open Harnessly

Апстрим — GitLab Tixly, `https://gitlab.ticksly.ru/harnessly/harnessly` (remote `gitlab`), а не GitHub
`ly-solutions/harnessly`: на GitHub лежит зеркало со сжатыми sync-коммитами и своими тегами, его история с GitLab
не сходится. С v0.16.516 база берётся только из GitLab.

Ветка `klodik`: релизный тег апстрима и сверху наши коммиты. Старые базы лежат ветками `klodik-<версия>`, а то, что
реально стояло на машине, отмечено тегами `klodik-v<версия>-fish.<n>`.

База: GitLab `main` e3ad4227a (2026-12-20, 0.422.0 + 14 коммитов, без тега), версия `0.422.0+fish.<n>.main.e3ad4227`. С 0.420.x апстрим ведёт вторую
нумерацию релизов без `v` (`0.420.3` = `v0.16.687`); база берётся по ней. На GitHub апстрим лежит сжатыми коммитами
`klodik-base-v<версия>` (дерево равно тегу, родитель — прошлая база): в истории GitLab есть бинарник на 163 МБ
(`5f591f761`, удалён в `452218201`), и GitHub такой push не принимает. Наши патчи при следующем переезде —
`klodik-base-main-e3ad4227..klodik` (без тега база зовётся по коммиту). Без дефиса после `X.Y.Z`: `X.Y.Z-что-то`
по semver предрелиз, меньше `X.Y.Z`, и страница предлагает «обновиться» до той же базы. Прошлые базы: 0.422.0 — ветка `klodik-0.422.0`, тег `klodik-v0.422.0-fish.1`; v0.16.687 — ветка `klodik-0.16.687`, теги `klodik-v0.16.687-fish.1`, `bin/fork/0.16.687+fish.2`; v0.16.550 — ветка
`klodik-0.16.550` (бывший `klodik`), теги `klodik-v0.16.550-fish.1`…`-fish.3`; Прошлые базы: v0.16.534 — ветка `klodik-0.16.534`, теги `klodik-v0.16.534-fish.1` (с `feat(people)`) и `-fish.2`; v0.16.516 — ветка `klodik-0.16.516`, тег `klodik-v0.16.516-fish.1`; v0.16.399 (с GitHub) — ветка `klodik-fish7`, тег `klodik-v0.16.399-fish.7`; v0.16.397 —
ветки `klodik-0.16.397`, `klodik-antigravity` (стоял как `0.16.397+fish.5`); v0.16.355 —
теги `klodik-v0.16.355-fish.1`, `klodik-v0.16.355-fish.2` (с `feat(people)`); v0.16.283 — `klodik-v0.16.283-fish.1`;
`upstream/main` f8bd105e — `klodik-v0.16.200-fish.3`; v0.16.200 — `klodik-v0.16.200-fish.1` и ветка
`klodik-keep-views`; v0.16.187 — `klodik-v0.16.187-fish.1`; `upstream/main` 3aba1cc — ветка `klodik-0.16.124-main`;
v0.16.154 (откачен из-за багов) — `klodik-0.16.154`; v0.16.86 — `klodik-0.16.86-browser`.

Патчи:
- `fix(tmux)`: `exec` перед login shell в `shellLaunchCommand`. Под fish без него агенты не стартуют
  («agent launch did not come up»).
- `fix(voice)`: `RUNTIME_VOICE_LANG` важнее языка, который присылает страница (иначе русская речь переводится на
  английский), и быстрые промежуточные проходы с `audio_ctx`.
- `feat(brand)`: название klodik.tech (по умолчанию `RUNTIME_APP_NAME`, заголовок, manifest, вход, боковая панель) и
  значок Claude (оранжевая «искра» на тёмной плитке) вместо «h.». Команда `harnessly`, пути `~/.harnessly` и API
  не переименованы.
- `ci(klodik-web)`: страницу собирает GitHub Actions (на push в любую ветку, кроме main), артефакт `web-dist`.
  Название дизайн-инструмента берём апстримное (`Sinopia Studio` с v0.16.550). Можно и локально: `~/.local/opt/node24`, `corepack pnpm install && corepack pnpm build` в `web/`.
- `feat(projects)`: удаление проекта машины (`project.delete {id, chats: keep|delete}`, событие `project_removed`): чаты
  уходят в общий список или удаляются вместе с ним. Кнопка «Удалить проект» в настройках проекта.
  В апстриме с v0.16.516 есть своё удаление, но только для проектов профиля хаба (HRN-1856, меню проекта).
- `feat(tracker)`: вкладки агентов получают `YOUTRACK_TOKEN`, когда задан `RUNTIME_TRACKER_URL` (`services.AgentEnv`,
  токен читается при каждом запуске вкладки). Так Codex ходит в MCP-сервер трекера через `bearer_token_env_var`.
- `feat(app-views)` (для приложения Коворкинг, `~/apps/klodik.coworking`): `chat-handoff.ts`. `pane.open("chat:<id>")`
  со страницы приложения меняет чат рядом с видом или отправляет его через BroadcastChannel на страницу, где был фокус;
  `resume:`/`new:`/`stop:` запускают и останавливают работу; вид знает чат рядом с собой (`context.shown`). С v0.16.187
  `chat:` есть и в апстриме (`agents.ts`, право `agents.read`): проверку и запасной `openConversation` берём оттуда.
  С v0.16.283 страница приложения — сцена Sinopia (`useSiteStage`): чат рядом с видом следит за `?chat=` сам, поэтому
  `chat` убран из `key` страницы в `shell.tsx`, а сессия вида держится в state `sessionConv` в `app-main.tsx`.
  С v0.16.355 на странице несколько окон (`StageFrame`): им идёт `sessionConv`, а чат рядом — пропом `shownChat`.
- `fix(composer)`: Enter отправляет на ноутбуке с сенсорным экраном. Переносом строки он остаётся, только когда у
  устройства нет ни мыши, ни тачпада, и никогда на Windows: Chrome там говорит `any-pointer: fine` = нет и на ноутбуке с
  тачпадом (`enterIsNewline` в `composer/keys.ts`).
- `feat(connect)` (приложение): сторона рантайма у Harnessly Connect с v0.16.687 в апстриме (наш MR «Где работает…»,
  620c0c0da, и их правки HRN-2201/2209), а само приложение для ноутбука апстрим выпускает в
  `ly-solutions/harnessly-connect`. Наши ноутбуки ставят и обновляют его из релизов `connect-v*` этого репозитория, поэтому
  у нас остаются `cmd/connect`, `cmd/connect-sign`, `.github/workflows/connect-release.yml` и
  `DefaultReleases = "arklual/harnessly"` в `internal/connect/install.go`.

Убрано, потому что это теперь делает хаб:
- `feat(people)` (личное и рабочее на одной машине, был с v0.16.355 по `klodik-v0.16.534-fish.1`): с 2026-12-04
  разделение держат пространства хаба `hub.klodik.tech` («arklual — личное», «Маша — личное», «Общее» — эта машина).
  Поля `settings.people`, `owner`, `startedBy`/`by` в старых `me.json` и записях чатов рантайм просто не читает.

Заменено браузером агента:
- `feat(chrome)` (вкладка «Chrome агента», `internal/chromeview`): её заменила вкладка браузера со своими профилями.
  `kaplya-chrome.service` и `chrome` в `~/.claude.json` пока работают, но в панели этот Chrome больше не виден.

Уже в апстриме, поэтому из наших патчей выброшено:
- экранирование промпта для fish (`ForAnyShell`, v0.16.16);
- `-nc` у whisper-server (v0.16.16);
- папка проекта, `project.update` и «Настройки проекта» (наш PR #15, вошёл в v0.16.24);
- файлы, которые не картинки, доходят до агента (`attach.UploadItem`, v0.16.86);
- браузер агента (наш PR #22, вошёл в main 2026-11-06): инструменты агента теперь `chrome_*`, а `browser_*`
  принадлежат браузеру панели (`internal/browseract`); вместе с ним пришли ответ на вопрос о доверии папке по одному
  шагу (`fix(status)`), CLI в чате своей tmux-сессии и привязки проектов при загрузке каталога;
- куки preview-слота без Partitioned, когда слоты одного сайта со страницей (p1…p8.klodik.tech рядом с
  harnessly.klodik.tech): наш `sameSite()`, в апстриме `sameSiteOrigins` (v0.16.187);
- виды приложений работают, пока их не видно (вкладка панели и своя страница приложения), карточка лимитов в узком
  поле и чип лимитов у поля страницы приложения, окно чата над приложением тянется за любой край (наши PR #62–64,
  вошли в main 2026-11-12, sync fe6a32d, v0.16.283);
- провайдер Antigravity (родные чаты через TUI, картинки, проверка настроенного `agy`, чтение транскриптов только из
  доверенных корней; наш PR #115 закрыт, код пришёл sync'ом в v0.16.398/399);
- ACP-мост Antigravity (`harnessly antigravity-acp`, `internal/agents/antigravity/acpbridge`,
  `cmd/runtime/v2_agyinput.go`), с ним уровень модели из списка, продолжение хода после временной ошибки бэкенда и
  bypass в выборе режима рядом с мостом (вошёл в GitLab как HRN-1863, v0.16.516);
- Harnessly Connect: протокол, FUSE, `connect-bash`, `connect-chat`, «Где работает…» (v0.16.687);
- модель диктовки «Подписка ChatGPT» (`internal/voice/cloud/chatgpt.go`, наш PR #20, вошёл в main 2026-11-06).

## Обновление

    # GitLab закрыт Teleport (tl.ticksly.ru): клиентский сертификат держит tbot в ~/.tbot-gitlab/certs,
    # токен — в сейфе `token-gitlab-ticksly-ru`, git берёт его через ~/.tbot-gitlab/askpass.sh (логин oauth2).
    # remote `gitlab` уже настроен: fetch +refs/heads/main:refs/remotes/gitlab/main, tagOpt --tags,
    # http.https://gitlab.ticksly.ru/.sslCert и .sslKey в .git/config.
    harnessly secret run --env GL_TOKEN=token-gitlab-ticksly-ru -- \
      env GIT_ASKPASS=$HOME/.tbot-gitlab/askpass.sh GIT_TERMINAL_PROMPT=0 git fetch gitlab
    git worktree add .worktrees/kXYZ -b klodik-X.Y.Z vX.Y.Z   # основная папка обычно грязная: переезд в worktree
    git cherry-pick -x <наши коммиты>   # список: git log --oneline <прошлый тег>..<прошлая ветка>, без docs(fork)/style
    git push origin klodik-new                       # klodik web: lint, typecheck, тесты страницы
    # Бинарники собирает Actions (klodik bin): ни этой машине, ни arklual-dev не хватает памяти на go build рантайма
    # (один пакет хочет больше 3.5 ГБ; на arklual-dev сборка выбила OOM-ом прод — YouTrack и hindsight, 2026-12-18).
    git tag bin/fork/X.Y.Z+fish.1 && git push origin bin/fork/X.Y.Z+fish.1   # и bin/hub/X.Y.Z, bin/arklual/X.Y.Z
    gh run download <id> -R arklual/harnessly -n bin-fork -D ~/.cache/klodik-release/X.Y.Z/fork   # SHA256SUMS внутри
    # хаб: ветки klodik-hub-X.Y.Z и klodik-arklual-X.Y.Z на klodik-base-vX.Y.Z; выкат — скрипты в
    # ~/.cache/klodik-release/0.16.687/ (hub-install.sh от root, fork-install.sh) с бэкапом и откатом
    install -m755 fork/runtime ~/.local/bin/harnessly-runtime
    install -m755 fork/harnessly ~/.local/bin/harnessly              # браузеру нужна команда `harnessly browser`
    printf '{"version": "X.Y.Z+fish.1", "commit": "<sha>"}\n' > ~/.local/share/harnessly/release.json
    # RUNTIME_RELEASE_FILE: /api/health отвечает версией из него, а не из ldflags
    systemctl --user restart harnessly-runtime                      # KillMode=process: вкладки живут

Без Actions можно вынуть страницу из релизного бинаря (`extract_embed.py <релиз>/runtime dist web/dist`) и прогнать
`python3 -I scripts/klodik-dist.py web/dist`: скрипт ставит наше название и значок прямо в собранные файлы.

## Harnessly Connect

Сторона рантайма — апстрим (docs/connect.md). У нас только приложение (`cmd/connect`, `cmd/connect-sign`) и его релизы
`connect-v*` в arklual/harnessly; см. патч `feat(connect)` выше.
