---
name: design-kit
description: Make, change, check or install a design kit for Sinopia — a design system whose real components, tokens and assets boards build pages from and the kit screen shows. Two kinds, one format - a library kit built from a React package (real props, real tokens, real imports, for prototypes that become production code) and a draft kit written by hand inside a project for a quick prototype. Use when the person asks to make a design system, UI kit or kit for Sinopia, to turn a component library into a kit, to make a draft kit for a prototype, when you see a design-system.json, a kit.json or a `harnessly design kit` command, or when a kit does not show or check.
---

# Making a design kit for Sinopia

The contract — every file, every field, what the kit screen and the boards read — is a page of the built-in docs. Read
it first, whole; this skill is the order of work and the traps, not the format:

```sh
harnessly docs read agents/design-kits
```

When the page and what you see in the code disagree, the code wins (`internal/designkit/`, `internal/design/kit_*.go`
in harnessly) — say so in your answer, the page needs fixing.

## First: which kind

Ask the person only if the request does not tell you.

- **Library kit** — there is a React package (theirs or a public one) and pages built on the kit should become code
  that imports from it. Source of truth: the package. You build in the package's repository, its CI publishes the kit.
- **Draft kit** — there is no library, or they want to try a look quickly. Source of truth: the kit folder. You write
  it inside the project as `ds/<folder>/`.

## A library kit, step by step

1. **Inventory before anything.** List the package's exports (its `index.ts`, `package.json` `exports`), component
   families, the CSS files that define its tokens, fonts, icons. Save the list as a file next to the build
   (`kit-inventory.md`); every line ends up in the kit or in the README's «not in the kit» list with a reason.
2. **Bundle.** One IIFE at `components/bundle.js` assigning `window.<Namespace>`, built with esbuild from the exports;
   `react`, `react-dom`, `react/jsx-runtime` mapped to `window.React` / `window.ReactDOM`, never bundled. Styles into
   `components/bundle.css` inside `@layer kit-<id>`. If the package needs a provider, export it and name it in
   `kit.root`.
3. **Tokens.** Read the real CSS variables and write `tokens.json` as **lists** (Claude Design's shape, a value per mode,
   `usage` on each) plus `tokens.css`. Resolve `var()` and `color-mix()` to values. Never invent a value: a token the
   source lacks is named in the README.
4. **Components.** For each export that is a component: `props` from the TypeScript types (react-docgen-typescript or
   the compiler API), refined by hand where a `string` is really an enum; `variants` and `sample` from its stories or
   examples; a card `components/<Comp>/README.md` (below); `preview` set so the kit screen renders it live.
5. **Templates.** Four to six whole pages from the components that cover what people prototype in this product
   (a list with filters, a record's page, a form, a dashboard, an empty state). Each is a board in
   `_harnessly/layouts/<id>.dc.html` with a thumbnail in `_harnessly/thumbs/`.
6. **README** of the kit: what it is, rules (density, one primary action, how tokens are named), the **Consuming**
   section (namespace, files in load order, root) and the index — one line per component, `name — first sentence`.
7. **Check, pack, install** (below). The build is a script in the package's repository (`npm run build:kit` or similar)
   that its CI runs on a release tag, so a kit version always equals a package version.

## A draft kit, step by step

1. Agree the look in two or three sentences (palette, type, density, radius) — or take it from the request.
2. `tokens.json` + `tokens.css`, light and dark.
3. 10–15 components written with `React.createElement` in `components/bundle.js` (no JSX, no build, no imports):
   Button, Input, Select, Checkbox, Switch, Card, List, Tabs, Dialog, Badge, Avatar, Alert, Table. Name them and
   their props the way real libraries do (`variant`, `size`, `disabled`, `onChange`), so the draft maps onto a library
   later. Styles in `components/bundle.css` inside `@layer kit-<id>`, using the tokens.
4. `design-system.json` with `kit.source: "draft"`, a card per component, the README.
5. Put it in the project at `ds/<folder>/` and run the check after **every** change.

## Component cards: write them for the agent that comes after you

The agent that builds pages from the kit knows only what the cards say. For each component,
`components/<Comp>/README.md`:

- **First sentence: what it is for** — the same text as its `description` in `design-system.json`. «A button
  component» says nothing; «The main way to act on a page: submits a form, starts a flow» does.
- **When to use / When not to use.** The «not» part names the component to take instead: that is how look-alikes are
  told apart (Select vs Combobox, Dialog vs Drawer, Alert vs Toast, Badge vs Tag).
- **Props** table: name, values, default, what it changes on screen.
- **Example** as board markup: `<x-import component-from-global-scope="Ns.Comp" …>`, camelCase props kebab-cased,
  booleans and objects in `{{ }}`.
- **In code** (library kits): the real import.

Then do the reader's test yourself: from the README's index alone, could you pick the right component for «a field
to choose one city from 300»? For «confirm deleting an event»? If two lines read alike, rewrite them.

## Check, pack, install

```sh
harnessly design kit check <folder>                          # until it reports nothing
tar -czf <id>-<version>.tar.gz -C <folder> .
harnessly design kit install <id> <version> <id>-<version>.tar.gz
harnessly design kit search <id> <words>                     # the kit screen's search: try what a person would type
harnessly design kit show <id> component:<Comp>
```

Then open the kit screen in Sinopia and look: every section there, components render live, thumbnails show. A
version is immutable: a fix is a new version.

## Traps

- `groups` and `assetGroups` mean different things in a claude.ai design system's index (asset group names, uploads
  by blob id) and in a kit (the canvas shapes). Copying an index from claude.ai as is gives a theme with no canvas.
- The live preview loads `components/bundle.js` and `components/bundle.css` — not `bundle.js` at the root.
- A bundle that carries its own React renders, then breaks on the first hook. Map React to the page's.
- `tokens.json` as a name→value map (W3C/DTCG) is valid JSON the readers ignore: lists only.
- Rules on `html`, `body`, `*` outside the kit's layer restyle every board that loads the kit.
- Light and dark are modes of one theme's tokens; a second theme is a second look (another brand), with its own folder
  and `kit.json`.
