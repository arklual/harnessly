# Presentations: contracts and file ownership (TCK-3206, WP0)

Handoff for the packages that build presentations on top of WP0. The plan (sections 1–3) is the contract; this note
records what WP0 fixed where the plan left a choice, and which files each package owns. Fill your own stubs, add your own
files, and do not edit another package's files. If a contract here is wrong for you, say so to the lead instead of
changing it in place.

## What WP0 put in place

- **Go types:** `internal/design/deck_types.go` holds every JSON shape of §1.2–1.3 (`DeckSettings`, `DeckSlide`,
  `DeckComment`, `DeckGuestResolution`, `DeckRecMeta`, `DeckEvent`, `DeckTranscript`, `DeckEdit`, `DeckRecording`,
  `DeckChapter`, `DeckState`, `DeckPatchRequest`, `DeckPptxStyle`, `DeckTidied`, `DeckExportJob`), the file paths
  (`DeckSettingsFile`, `DeckNotesDir`, `DeckCommentsDir`, `DeckThemeCSS`, `DeckRecDir`, `DeckExportsDir`,
  `DeckPublishedDir`), the built-in themes and fonts, `DeckNotesSeconds`, and the exporter registry.
- **Go stubs:** every route handler exists and answers 501 `{error, code:"not-implemented"}` (`deckNotYet`). They are
  split into one file per package (below), so filling a body never touches another package's file.
- **Routes:** `cmd/runtime/routes_design_deck.go` registers all of §1.3. JSON routes dispatch by method inside the
  handler (as `Check` does): `GET|POST /design/deck/rec`, `POST|PATCH /design/deck/comments`, `GET|POST
  /design/deck/export`. Body routes: `pptx-style`, `rec/chunk`, `rec/media`, `export/file`.
  `cmd/runtime/routes_design_deck_test.go` checks each path matches exactly one route.
- **History:** `.media` is in `historyIgnoredDirs` (the exclude file golden is updated).
- **Wire:** `wire.DesignlyCreate` has `Deck *DesignlyDeck` (`minutes`, `slides`, `tone`, `script`, `style{source, vars,
  layouts}`) and `AttachmentIDs []string`, both `omitempty`. Schema `DesignlyDeck`, `DesignlyDeckStyle` and the enum
  `DesignDeckTone`; TS `DesignlyDeck`, `DESIGN_DECK_TONES`. `v2Designly.Create` already passes `AttachmentIDs` into the
  first message; it does not read `Deck` yet (WP1). Test: `internal/wire/designly_deck_test.go`.
- **Web:** `features/designly/deck/{types,wire,api,bridge,notes-len,deck-view}.ts(x)`, `stores/deck.ts`,
  `bindings/designly-deck.tsx`, empty `styles/deck.css` and `deck-media.css` (in `order.ts` after `site-pane.css` and
  in `guest/main.tsx`), `locales/{en,ru}/next-deck.json` (241 keys), `ISiteStage.context` / `ISiteStage.ask` (optional,
  declared only). Tests: `deck/wire.test.ts`, `deck/bridge.test.ts`.
- **Switch:** `bindings/designly-site.tsx` renders `<DesignlyDeck>` when `project.design.kind === 'slides'`. Until WP3
  replaces the body, `DeckView` renders its `fallback` prop, which is the ordinary site view, so nothing regresses.

## Decisions where the plan left a choice

1. **Stub layout.** Not one `deck_types.go` with all stubs, but one stub file per package (table below), so the eight
   packages never edit the same Go file. Types stay in `deck_types.go` (WP0; changes go through the lead).
2. **Tidy's model call.** `design.API` got `OneShot func(ctx, prompt) (string, error)`. `routes_design_deck.go` sets it
   from `deckOneShot(d)` in `cmd/runtime/deck_tidy.go` (WP1 fills it from the titler's call). The handler `DeckTidy`
   lives in `internal/design/deck_routes.go` and answers 503 while `OneShot` is nil.
3. **Times are ms everywhere:** events, segments, parts, takes, chapters (`DeckChapter.T`), `cutMs`. `rev` is a Unix ms.
4. **Export role is view.** A team member who may only look can still download a PDF; guests read only what is published.
   Patch, notes, settings, tidy, recordings are edit; comments are comment; GET deck and rec are view.
5. **`DeckEdit` defaults:** `{cut:true, subs:true, kept:[], cursor:"smooth", cam:"br"}` (`DefaultDeckEdit`); `cursor` is
   `smooth|off`, `cam` is `br|bl|tr|tl|off`.
6. **Exporter registry** (`RegisterDeckExporter(format, DeckExporter{Needs, Ext, Run})`): WP7 registers pdf, png, pptx,
   html from `init()` in its own files; WP6 registers mp4 the same way. `Needs` lists `"chrome"` / `"ffmpeg"`; the job
   runner (WP7) fails a job at once with a worded reason when one is missing.
7. **Settings validation bounds:** minutes 1..180, slides null or 2..40, ≤32 `--deck-*` vars of ≤64 chars, layouts
   0..200, ≤20 attachments. `deck` on a non-slides create is refused. An older runtime refuses the new fields (strict
   decode), so the page sends `deck` and `attachmentIds` only for a deck.
8. **Theme vars for Фиолет and Лес** are the board's (`--s-*` renamed to `--deck-*`), including panel and line.
9. **Patch and chunk refusals are values, not throws,** in `deck/api.ts`: `patchDeck` → `{ok:false, code:'changed'|
   'dynamic'}`, `sendDeckChunk` → `{ok:false, next}`. All other calls throw `RuntimeError`.
10. **Store:** `stores/deck.ts` keeps `IDeckState` per artifact; `setDeck` ignores a read with an older `rev` than held;
    `changeDeck`, `putDeckSlide`, `putDeckComment`, `putGuestResolved`, `putDeckSettingsLocal` patch a deck already read.
    A deck not read yet has no entry (loading ≠ empty).
11. **Deck host props** (`IDeckViewProps` in `deck-view.tsx`): the site keeps the preview slot; the deck gets `src` (the
    board on screen, ticket address on the first frame) and `frameSrc(path)` (plain address of any board once the first
    frame loaded) for the crossfade frame, `path` / `onGo`, `stage`, `pane`, `access`, `fallback`.
12. **`ISiteStage.context`** takes `{label, text} | null` (`label` is the chip, `text` the annotation body);
    **`ask(text)`** sends a message as the person. Both optional; WP4 implements them in `site-stage.tsx` and
    `pane-stage.tsx`.
13. **Bridge:** `tk:deck-hover` with `tpl:null` means "over nothing" (rect null). `cleanDeckHtml` keeps only
    `b strong i em u s br` without attributes, on the host side too. `readPickedPoint` reads the new `point` of
    `tk:picked`. `postDeck` posts only to the frame's own origin.
14. **Locales:** one namespace `next-deck.json`, keys `next.deck.<component>.<name>`, sorted, components named after the
    planned files without the `deck-` prefix (`bar`, `strip`, `toolbar`, `overlay`, `subs`, `pager`, `panel`, `chat`,
    `notes`, `comments`, `style`, `menu`, `share`, `mdock`, `sheets`, `create`, `settings`, `show`, `rec`, `done`, `cut`,
    `guest`, plus `toast`, `stage`, `edit`). Counted texts are plural objects (`done.summary`, `create.styleBody`,
    `settings.words`; use `plural(n, key, {...})`). New texts the board does not have: `edit.dynamic`, `edit.changed`,
    `toolbar.bold/italic`, `toolbar.shorterAsk`, `strip.addAsk`, `style.layoutAsk`, `show.behind`, `menu.needs*`,
    `menu.noRecording`, `menu.failed`, `rec.noDevices`, `notes.doneAllToast`, `toast.linkCopied` (share's «Копировать»,
    per plan risk note). Keyboard letters (C, P, R, F, Esc, →) are not texts. Board mock content (slide texts, demo
    chat, names) is not seeded. A package adds keys only under its own components.
15. **CSS:** `deck.css` and `deck-media.css` carry one banner per package; write only inside yours.

## File ownership

Shared files are owned by WP0 and changed only through the lead: `deck_types.go`, `routes_design_deck.go`,
`deck/types.ts`, `deck/wire.ts`, `deck/api.ts`, `deck/bridge.ts`, `stores/deck.ts`, `designly-site.tsx`, `order.ts`,
`guest/main.tsx`, `wire/designly.go`, `frames.json`, `v2.ts`. A package that needs a new field in a shared type asks for
it; additive reader fields may be added by the package that serves them, with a test.

| WP | Owns (fill or create) | Shared, own block only |
|---|---|---|
| WP1 model, notes, comments, settings, tidy, create backend | `internal/design/deck_routes.go` (Deck, DeckSettings, DeckNotes, DeckTidy, DeckComments, DeckPptxStyle), new `deck.go`, `pptx_theme.go`, `cmd/runtime/deck_tidy.go` (`deckOneShot`), `v2_designly.go` (`kindLine`, reading `c.Deck`), `internal/hlcli/design.go` (`design notes`), `texts/guide.md`, `guide.ru.md` | CHANGELOG |
| WP2 board patching, client.js deck bridge | `internal/design/deckpatch.go` (DeckPatch), `texts/client.js`, `client.ru.js`, parity golden tests | — |
| WP3 editor shell | `deck/deck-view.tsx` (replace the placeholder body, keep `IDeckViewProps` additive), `bindings/designly-deck.tsx`, `deck-bar`, `deck-strip`, `deck-stage`, `deck-overlay`, `deck-toolbar`, `deck-subs`, `deck-style`, `deck-menu`, `deck-mdock`, `use-deck-keys`, `use-deck-bridge`, `layout.ts` | `deck-sheets.tsx` (`EditSheet`), `deck.css` shell block, locales `bar toolbar overlay subs pager strip stage style menu mdock edit toast` |
| WP4 panel, notes, dictation, comments | `deck-panel`, `deck-notes`, `deck-comments`, `dictation.ts`, `access/api.ts` `fetchGuestComments`, `context`/`ask` in `bindings/site-stage.tsx` and `pane-stage.tsx` | `deck-sheets.tsx` (`NotesSheet`), `deck.css` panel block, locales `panel chat notes comments sheets` |
| WP5 create and settings | `deck-create`, `deck-settings`, `designly-home.tsx` tile, `routes.ts` (`designlyNew`) | `deck.css` create block, locales `create settings` |
| WP6 recordings, montage data, MP4 | `internal/design/deckrec.go` (DeckRec, DeckRecChunk, DeckRecEvents, DeckRecFinish, DeckRecEdit, DeckRecMedia), new `deckcut.go`, `deckmp4.go` (registers mp4) | — |
| WP7 static exports, job system | `internal/design/deckjobs.go` (DeckExport, DeckExportFile, the queue), new `deckpdf.go`, `deckpng.go`, `deckpptx.go`, `deckhtml.go`, web `deck/exports.ts` | — |
| WP8 show, record, done, montage UI | `deck-show`, `deck-rec`, `prompter.ts`, `recorder.ts`, `deck-done`, `deck-cut` | `deck-media.css` show block, locales `show rec done cut` |
| WP9 share, guest deck, public media | `deck-share`, `deck-guest`, `deck-video`, `guest/guest-app.tsx`, `guest/guest-config.ts`, `internal/design/public.go` | `deck.css` share block, `deck-media.css` guest block, locales `share guest` |
| WP10 gateway (the gateway's own repository) | the guest gateway script, its tests, optional migration | — |

Every package adds its own CHANGELOG `[Unreleased]` line; conflicts there are resolved by the lead at merge.
