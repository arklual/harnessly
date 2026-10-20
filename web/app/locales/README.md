# Page language: dictionary shape and key convention (harnessly web/app)

- Module: `web/app/lib/i18n.ts` exports `t(key, params?)` and `plural(n, key, params?)`. English is the
  default; Russian comes from RUNTIME_LOCALE=ru (the page config's `locale`). Both are callable at module level.
- Files: `web/app/locales/en/<namespace>.json` and `web/app/locales/ru/<namespace>.json`, flat objects
  `{ "<key>": "text" }`. Every key exists in both files. A worker owns only its namespaces' files, so patches
  never touch the same file.
- Key: `<namespace>.<component>.<name>`.
  - namespace: the owned part of the tree (table below).
  - component: the file name in camelCase without extension (`doc-viewer.tsx` → `docViewer`).
  - name: short camelCase English meaning (`openConversation`, `copyLink`, `errorUnreachable`), unique in the file.
- Placeholders: `{name}` with a meaningful name (`{count}`, `{title}`, `{machine}`); `t('ns.c.k', { title })`.
  Template literals become a key plus params: `` `Открыть ${name}` `` → `t('ns.c.open', { name })`.
- Plurals: an object per category: en `{ "one": "{n} line", "other": "{n} lines" }`, ru `{ "one": "{n} строка",
"few": "{n} строки", "many": "{n} строк", "other": "{n} строки" }`, used with `plural(n, key)`. Replace the
  hand-written Russian plural helpers (`% 10`, `% 100`) with `plural`.
- JSX: text becomes `{t('…')}`; attributes `title="…"` become `title={t('…')}`.
- Not translated (stay as they are): regular expressions that recognise Russian data (tracker states, speech-
  recognition noise), tests, and strings the runtime or another service compares against (protocol values).
- Search keywords for command lists (cmdk `value` strings) get English keywords in en and keep the Russian ones in ru.
- English style: plain, short, sentence case, no em dashes in new copy (use a colon or a period).
- Done when `grep -rnP '[А-Яа-яЁё]' <your dirs> --include=*.ts --include=*.tsx` shows only the allowed exceptions,
  and `pnpm typecheck && pnpm lint && pnpm test` pass in web/.

## Namespaces and owners

| Worker | Directories (under web/app)                                                                                                         | Namespaces                                                                          |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| A      | components/agents/{stats,efficiency,design,devtools,vault,gallery}                                                                  | stats, efficiency, design, devtools, vault, gallery                                 |
| B      | components/agents/{inspector,pane,docs,sidebar,share,side-chat,chat,composer,header,ui} and the files directly in components/agents | inspector, pane, docs, sidebar, share, sideChat, chat, composer, header, ui, agents |
| C      | components/timeline, components/workspace, components/auth, components/ui, pages, hooks, main.tsx                                   | timeline, workspace, auth, primitives, pages, hooks                                 |
| D      | lib, types                                                                                                                          | lib, types                                                                          |

## Tools

- `web/scripts/i18n-extract.cjs <typescript> <app dir> <out.json>` lists every Russian literal with its position.
- `unique.json` + `en_00.tsv`, `en_01.tsv`: English already written for ids 0–559 (by source text);
  reuse it where your strings match.
