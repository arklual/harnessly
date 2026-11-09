# Design kits for Sinopia

A **design kit** is a design system packed so that Sinopia boards can use its real components, its tokens and its
assets, and so that the kit screen (tree, canvas, panel, search) can show it. This page is the contract: what a kit
folder holds, what each field means, how a kit is built, checked, installed and read. The code that reads it is
`internal/designkit/` (install, canvas, search) and `internal/design/kit_*.go` (serving, live previews, usage); where
this page and the code disagree, the code wins and this page is wrong.

The agent's side of it is the `design-kit` skill (`skills/upstream/agent-skills/plugins/harnessly/skills/design-kit/`):
it walks through making a kit step by step and points here for the details.

## Two kinds of kit, one format

| | Library kit | Draft kit |
| --- | --- | --- |
| What for | prototype pages that become production code | try an idea before any library exists |
| Source of truth | a React package (`@acme/ui`): its exports, its TypeScript types, its tokens | the kit folder itself |
| Components | the package's own, built into one browser script | small React components written by hand (`React.createElement`, no build step) |
| Props | from the package's types; `code.react` names the real import | written by hand, named the way real libraries name them |
| Tokens | the package's real tokens (its CSS variables) | a small set: colours in two themes, type, spacing, radius, shadow |
| Where it lives | built by the package's CI, published by version, installed on machines | in the project, `ds/<folder>/`; installed by version only when it is shared |
| Changes | a new version of the package, then of the kit; a version never changes | edited in place, checked after every change |
| Way out | — | a mapping onto a library kit, or released as a library |

Both use the same files and the same `design-system.json`, so an agent, a board, the kit screen and the search do not
need to know which kind they look at.

## The folder

A kit version is one folder. Its base is Claude Design's **Design System** format (the files a design system keeps
under `project/`); harnessly adds four things: the kit's identity, the canvas fields, `kit.json` for several themes,
and `_harnessly/` for what only harnessly reads.

```
<kit folder>/                      one theme: everything at the root; several: kit.json + one folder per theme
  design-system.json               the index: identity, namespace, canvas fields               REQUIRED
  README.md                        how to use the kit: rules, the Consuming section, the index  REQUIRED
  tokens.json                      tokens as lists (Claude Design's shape)                      REQUIRED
  tokens.css                       the same tokens as CSS variables
  fonts.css, fonts/<file>          @font-face and the font files tokens.json names
  components/bundle.js             ONE classic script that sets window.<namespace>              REQUIRED with components
  components/bundle.css            the components' styles
  components/index.d.ts            the types, as documentation
  components/<Comp>/README.md      one card per component (see "Component cards")             REQUIRED per component
  components/<Comp>/preview.html   a small page that renders the component (Claude Design's preview)
  assets/<group>/<file>            icons, logos, pictures, by group
  _harnessly/                      harnessly's own: thumbnails, layout boards, catalogs
  kit.json                         only for a kit with several themes
```

Paths are relative, without `..`, without a leading `/`. The live preview on the kit screen
(`internal/design/kit_view.go`) loads exactly `fonts.css`, `components/bundle.css` and `components/bundle.js` from the
theme folder: a kit that keeps its script elsewhere (`bundle.js` at the root) gets no live previews.

### Several themes: `kit.json`

```json
{ "title": "Acme UI",
  "themes": [ { "id": "light", "folder": "themes/light", "namespace": "Acme", "title": "Light" },
              { "id": "brand", "folder": "themes/brand", "namespace": "AcmeBrand", "title": "Brand" } ] }
```

Each `folder` is a full theme folder as above. Without `kit.json` the version root is the only theme (`default`).
A theme is a different look of the same kit (a second brand, a print theme). Light and dark of one look are **modes**
inside one theme's tokens, not two themes.

## `design-system.json`

```json
{
  "v": 3,
  "title": "Acme UI",
  "namespace": "Acme",
  "libraries": [],
  "kit": { "id": "acme-ui", "version": "1.4.0", "source": "library",
           "package": "@acme/ui", "root": "AcmeRoot", "cssLayer": "kit-acme-ui", "tokenPrefix": "--acme-" },
  "sections": { "foundation": { "title": "Foundation" }, "components": { "title": "Components" },
                "templates": { "title": "Page templates" }, "assets": { "title": "Assets" } },
  "groups": [ … ],
  "assetGroups": { … },
  "templates": [ … ]
}
```

| Field | Meaning |
| --- | --- |
| `v` | `3`. |
| `title` | the kit's name on the screen. |
| `namespace` | the global the bundle sets: `window.Acme`; boards write `Acme.Button`. A JS identifier. |
| `libraries` | Claude Design's list of what previews load; `[]` for a bundle that takes React from the page. |
| `kit` | the kit's own record. `id` and `version` are what install checks: an archive whose record says another id or version is refused (`designkit.checkManifest`). `id`: lower case, digits, `-`. `version`: `major.minor.patch`. `source`: `library` or `draft`. `package`: the npm name (library kits). `root`: the provider component every board wraps its content in, if the kit needs one. `cssLayer`, `tokenPrefix`: see "Bundle rules". |
| `sections` | titles of the tree's four sections. The ids are fixed and so is their order: `foundation`, `components`, `templates`, `assets`. A section shows only when it has something. |
| `groups` | the components, by group (below). |
| `assetGroups` | icons, logos and pictures (below). |
| `templates` | page templates and other layouts (below). |

A theme without `groups`, `assetGroups` and `templates` has no canvas: the kit screen shows it by its boards, the
way older kits are shown.

**Name clash with Claude Design.** In Claude Design's own index `groups` is a list of asset group *names*
(`["Logos", "Icons"]`) and `assetGroups` keeps uploads by blob id. In a kit both are the canvas shapes below. A file
copied from a claude.ai design system must have them rewritten, or the theme's canvas does not read.

### `groups`: components

```json
"groups": [
  { "id": "actions", "title": "Actions",
    "components": [
      { "id": "Button", "name": "Button",
        "description": "The main way to act on a page: submits a form, starts a flow. One primary button per area.",
        "props": [
          { "name": "appearance", "type": "enum", "values": ["primary", "secondary", "ghost"], "description": "visual weight; primary once per area" },
          { "name": "size", "type": "enum", "values": ["s", "m", "l"], "description": "height 32 / 40 / 48 px" },
          { "name": "loading", "type": "boolean", "description": "shows a spinner and blocks clicks" },
          { "name": "children", "type": "node", "required": true, "description": "the label, a verb: «Save», «Create event»" }
        ],
        "variants": [
          { "id": "primary", "name": "Primary", "props": { "appearance": "primary", "children": "Save" } },
          { "id": "ghost", "name": "Ghost", "props": { "appearance": "ghost", "children": "Cancel" } }
        ],
        "sample": { "children": "Save" },
        "preview": "components/Button/preview.html" } ] } ]
```

| Field | Meaning |
| --- | --- |
| `id` | the export's name in the namespace: the board writes `<x-import component-from-global-scope="Acme.Button">`. Dotted parts work on boards (`Field.TextInput`), but the kit screen's live preview draws only one-word ids. |
| `name` | the title on the screen. |
| `description` | **what it is for and when to take it**, one or two sentences. The search, the panel and an agent choosing a component read it. «A button» is not a description. |
| `props[]` | `name`, `type` (`enum`, `boolean`, `number`, `string`, `color`, `node`, `function`, `object`, `array`), `values` for an enum, `required`, `description`. The panel draws a field per prop; `node`, `function` and `object` are not edited there. |
| `variants[]` | named sets of props the screen offers; the first one is the canvas tile. |
| `sample` | props that make it render with sensible content; the play board starts from it. |
| `preview` | when set, the screen renders the component live (`/kitv/…/_play.dc.html`) from `components/bundle.js`. |

Every component a board may use is listed here. An export that is not (a hook, an internal part) is not a component
of the kit.

### `assetGroups`: icons, logos, pictures

```json
"assetGroups": {
  "icons": { "title": "Icons", "kind": "icon", "component": "Icon", "prop": "name", "order": 1,
             "items": [ { "name": "calendar", "file": "assets/icons/calendar.svg" } ] },
  "logos": { "title": "Logos", "kind": "logo", "order": 2,
             "items": [ { "name": "acme", "file": "assets/logos/acme.svg", "dark": "assets/logos/acme-white.svg" } ] } }
```

`kind`: `icon`, `image` or `logo`. `component` and `prop` say how a board draws an item (`<x-import
component-from-global-scope="Acme.Icon" name="calendar">`). `file` and `dark` are relative to the theme folder. Large
groups are fine: the screen packs them into atlases when the version is installed.

### `templates`: page templates

```json
"templates": [
  { "id": "pages", "title": "Pages", "kind": "page", "aspect": [16, 10],
    "description": "Starting points for admin pages; copy one and fill it.",
    "sections": [
      { "id": "lists", "title": "Lists",
        "layouts": [
          { "id": "list-with-filters", "name": "List with filters",
            "purpose": "A table of records with search, filters and a primary action above it.",
            "board": "_harnessly/layouts/list-with-filters.dc.html",
            "thumb": "_harnessly/thumbs/list-with-filters.png",
            "slots": [ { "key": "title", "kind": "text", "sample": "Events" } ] } ] } ] } ]
```

A layout is a whole page (or slide) made of the kit's components. `board` is a ready board in the theme folder;
when it sits at `_harnessly/layouts/<id>.dc.html` a project can take it by its address `<kit>/<theme>/<layout>`.
`thumb` is its picture on the canvas (PNG or JPEG, the layout's aspect). `purpose` is what the search and an agent
read to pick it. `slots` are what a person or agent fills: `text`, `image`, `chart`.

## `tokens.json`

Claude Design's shape: every family is a **list**, never a name→value map.

```json
{ "name": "Acme UI", "version": 1,
  "color": { "themes": [ { "id": "light", "name": "Light" }, { "id": "dark", "name": "Dark" } ],
             "tokens": [ { "name": "surface-1", "value": { "light": "#ffffff", "dark": "#14161a" }, "usage": "Page background." } ] },
  "type": { "fonts": [ { "family": "Acme Sans", "file": "fonts/AcmeSans-Regular.woff2", "weight": "400" } ],
            "families": { "sans": "\"Acme Sans\", system-ui, sans-serif" },
            "groups": [ { "name": "Text", "family": "sans",
                          "styles": [ { "name": "body", "fontSize": "15px", "lineHeight": "22px", "fontWeight": 400 } ] } ] },
  "spacing": { "tokens": [ { "name": "space-4", "value": "16px", "usage": "Card padding." } ] },
  "radius":  { "tokens": [ { "name": "radius-m", "value": "8px", "usage": "Buttons, inputs, cards." } ] },
  "shadow":  { "tokens": [ { "name": "shadow-1", "value": "0 1px 2px rgba(0,0,0,.08)", "usage": "Raised cards." } ] } }
```

- Names `[A-Za-z0-9][A-Za-z0-9_.-]{0,63}`, each once across all families but `type`.
- Colours: hex, `rgb()`, `hsl()`, `oklch()` without a function inside, or `"{other-token}"`. Named colours, `var()`
  and `color-mix()` are dropped by Claude Design's reader: resolve them at build time.
- A value per mode for every colour; the first mode is the default one.
- `usage` on every token: it is what an agent reads to choose one.
- A library kit takes the values from the package's real CSS (`--acme-*` variables) and never invents one. A token the
  source does not define is left out and named in the README, not guessed.

## Component cards: what a consuming agent reads

An agent building a page reads the kit's `README.md`, then the card of each component it considers. Nothing else
tells it what a component is for, so a kit is only as usable as its cards. `components/<Comp>/README.md`:

```markdown
# Button

The main way to act on a page: submits a form, starts a flow.       ← first sentence: what it is for

## When to use
- One primary action per area; secondary actions take `appearance="secondary"`.
## When not to use
- Navigation to another page: `Link`. An action in a table row: `IconButton`.
## Props
| Prop | Type | Default | What |
| `appearance` | `primary` · `secondary` · `ghost` | `primary` | visual weight |
## Example
<x-import component-from-global-scope="Acme.Button" appearance="primary">Save</x-import>
## In code
import { Button } from '@acme/ui';                                   ← library kits only
```

- The first sentence is the summary and matches `description` in `design-system.json`.
- «When not to use» names the component to take instead: that is how an agent tells look-alikes apart (`Select` vs
  `Combobox`, `Dialog` vs `Drawer`, `Toast` vs `Alert`).
- The example is board markup, the way the board will write it: camelCase props kebab-cased, booleans and objects in
  `{{ }}`, `children` as content.
- A library kit's card also gives the real import (`code.react`), so the board turns into code without guessing.

The kit's `README.md` starts with what the kit is and ends with a **Consuming** section: the namespace, the files a
board loads in order (`tokens.css`, `fonts.css`, `components/bundle.css`, `components/bundle.js`), the root component
if any, and an **index**: one line per component, `name — first sentence`, grouped as in `groups`.

## Bundle rules

- `components/bundle.js` is one classic script (IIFE) that assigns `window.<namespace>`; no `import`, no network, no
  literal `</script`. It takes `React` and `ReactDOM` from `window` and never carries its own copy: the board supplies
  React (18 on the upstream engine, 19 on ours), and two Reacts on one page break hooks.
- A library kit is built from the package's exports with a bundler (esbuild); `react`, `react-dom` and
  `react/jsx-runtime` are mapped to the page's globals. Build what the page's React runs: a package on React 19 needs a
  React 18 build for projects on the upstream engine (`@ticksly/design-system` keeps `bundle.r18.js` for that).
- A draft kit writes its components with `React.createElement` directly: it works on 18 and 19 and needs no build.
- Styles live in `@layer <cssLayer>`. Rules on `html`, `body` or `*` outside the layer are a bug: they restyle the
  whole board.
- A kit that needs a provider (theme, tokens, portals) exports it and names it in `kit.root`; boards wrap their
  content in it.

## Making a kit

### A library kit

1. **Inventory the package.** Its exports (`index.ts`, `package.json` `exports`), its component families, its tokens
   (the CSS files that define the variables), its fonts and icons. Write the list down: everything on it ends up in the
   kit or in the README's «not in the kit» list.
2. **Build the bundle** from the exports, React mapped to globals, styles into the layer.
3. **Tokens**: read the real CSS, write `tokens.json` (lists, a value per mode, `usage`) and `tokens.css`.
4. **Components**: `props` from the TypeScript types (react-docgen-typescript or the compiler API), refined by hand
   where types say too little (`string` that is really one of five values). `variants` and `sample` from the
   package's stories or examples. Cards from the package's docs: purpose, when to use, when not to.
5. **Templates**: a few whole pages from the components (a list with filters, a record's page, a form, a dashboard,
   an empty state); their boards and thumbnails.
6. **Check** (`harnessly design kit check <folder>`), pack the folder, publish it by version from the package's CI.

The build lives in the package's repository and runs in its CI, so a kit version always matches a package version.

### A draft kit

1. Decide the look in words: palette, type, density, radius.
2. Write `tokens.json` and `tokens.css` (two modes), then 10–15 components with `React.createElement`: Button, Input,
   Select, Checkbox, Switch, Card, List, Tabs, Dialog, Badge, Avatar, Toast or Alert, Table. Names and props as real
   libraries name them, so the draft maps onto a library later.
3. `design-system.json` with `kit.source: "draft"`, a card per component, the README.
4. Put it in the project as `ds/<folder>/` and check it after every change.

## Checking a kit

```sh
harnessly design kit check <folder>            # a kit folder before packing, or a project's ds/<folder>/
```

It reads the folder the way the kit screen and install do and reports every problem with its file. **Errors** (exit
1, do not pack): no kit record or a bad id or version, a namespace that is not a JS name, canvas fields in the wrong
shape (a claude.ai index's `groups`), a component without `description` or card, an enum without values, files the
fields name that are not there, `tokens.json` as a map or with colours the readers drop (`var()`, named colours), a
token name used twice, no `components/bundle.js`, a bundle that is a module or carries its own React, rules on `html`,
`body` or `*` outside a layer. **Warnings** (works, reads worse): a description too short to choose by, a card whose
first sentence differs from the description, no «When not to use» or example in a card, props or tokens without a
description, a colour without a value for a mode, no Consuming section, a layout without purpose or thumb.

It reads files only. Whether each component really renders is seen on the kit screen after install (live previews).

## Installing, using, finding

```sh
tar -czf acme-ui-1.4.0.tar.gz -C <folder> .
harnessly design kit install acme-ui 1.4.0 acme-ui-1.4.0.tar.gz    # or an https address, --header for a login
harnessly design kit list
harnessly design kit search acme-ui date picker                     # the kit screen's search, for an agent
harnessly design kit show acme-ui component:DatePicker              # description, props, variants, how to call it
```

A version is installed once and never changes; a board loads it from `/kit/<id>/<version>/<file>`. A layout taken by
its address copies its theme folder into the project as `ds/<theme>/`.

## Not done yet

- Projects do not yet record their kits (`meta.kits` is kept but not read): a board names the kit's files itself
  (HRN-407).
- No panel of component props on boards and no `harnessly design code` (board → TSX) yet.
- Kits of an organisation, draft kits on the kit screen without installing, several systems per project: see the
  design systems spec (HRN-778).
