# Video: contracts and file ownership (TCK-3231, WP0)

Handoff for the packages that build the «Видео» type of Sinopia Studio on top of WP0. Sections 1–2 are the plan's fixed
decisions and contracts; section 3 records what WP0 settled where the plan left a choice, with the names as built;
section 4 says who owns which file. Fill your own stubs, add your own files, and do not edit another package's files.
If a contract here is wrong for you, say so to the lead instead of changing it in place.

## 1. Fixed decisions

| # | Decision |
|---|---|
| D1 | A video project is a deck folder (`InitDeck` with defaults) plus `meta/video.json`. `IsVideo` = that file exists. `kindOf`: IsVideo → `video`, then IsDeck → `slides`. Deck routes (settings/style, notes, comments) keep working on it. |
| D2 | All times are integer **ms**. A comment's `t0`/`t1` are relative to its **scene**. A scene starts at the sum of the earlier scenes' durations; transitions never overlap scenes. |
| D3 | Board attributes: `data-tk-at` / `data-tk-out` are seconds as a decimal string (`"1.8"`) from the scene start. `data-build-in` takes `fade\|rise\|pop`, and `data-transition` on `<main>` takes `fade\|push\|magic`. In the MVP every transition is a **fade-in of the scene from `--deck-bg`** inside the scene itself (no crossfade); push and magic are treated as fade. |
| D4 | `video-runtime.js` applies `data-build-in` as a **pure function of t**: inline `opacity`/`transform` on every seek, re-applied to new nodes through a MutationObserver. No WAAPI objects (the engine's React may re-render and drop them). The agent's own `@keyframes` go through `getAnimations()` on the document and open shadow roots: `pause()` then set `currentTime`. The clock is replaced: `performance.now`, `Date.now`, `requestAnimationFrame`; `Math.random` gets a fixed seed. |
| D5 | Durations are computed **only in Go**. Auto duration = `clamp(round100(max(3000, lastMomentEnd + 600 + 1500, words / 2.5 × 1000)), 1000, 60000)` — `design.VideoAutoDur`. The web never derives durations; it only lays out what it gets. |
| D6 | Formats are `16:9` (1920×1080) and `9:16` (1080×1920). Draft renders are 960×540 / 540×960. Scenes are adaptive: one board laid out with `@container`. |
| D7 | Published files: `.media/published/video.mp4` (16:9), `video-9x16.mp4`, `chapters.json` (`[]DeckChapter`) and `video.json` (`{formats:{"16:9":{key,durMs,at}}}`). "MP4 is current" means the published key equals the current inputs key. |
| D8 | Guest index: `kind:"slides"`, `deck:{type:"video", video:{chapters, formats:[…], durMs}, pdf:false}`. A video link's `view`: `{v:1, deck:"video", video:true, stats, format:"16:9"\|"9:16"}`. `kind:"slides"` plus `deck.type` is a deliberate overload that keeps the MVP independent of the gateway; it switches to `kind:"video"` once WP-G is deployed everywhere. |
| D9 | Render: one job at a time through `deckTurn()`, at most 2 tabs (scenes in parallel), Chrome at low priority (started from a goroutine that called `lowerPriority()`), ffmpeg under `recNice` with `-threads 2`. Between frames it pauses while `/proc/loadavg` is above 1.5 × CPU count. A frame where nothing changed is not captured: the previous JPEG is piped to ffmpeg again. |
| D10 | No audio in the MVP (`-an`). Subtitles come from scene text (`meta/notes`), spread evenly over the scene, burned in with `mp4ASS`. The live player shows the same line as an overlay. |

## 2. Contracts

### 2.1 Files on disk

```
meta/video.json            {v:1, formats:["16:9"|"9:16",…≥1], fps:30, seconds:int|null (15..300), voice:"none", subs:bool}
meta/scenes/<pageId>.json  {v:1, dur:int|null (ms 1000..60000, null=auto), transition:{kind:"none"|"fade", ms:0..2000}|null}
meta/comments/<ULID>.json  DeckComment + {view:"video", t0, t1|null, format, block, frame}   (additive, omitempty)
.media/video/scenes/<key>.mp4   .media/video/frames/<key>.jpg   .media/video/renders/<16x9|9x16>/<hash>.mp4 (keep 3)
.media/published/{video.mp4, video-9x16.mp4, chapters.json, video.json}
```

The scene clip key is sha256 of: the board file's bytes and `deck-theme.css`; the newest mtime of the non-board files
under `project/` (assets and kits); `meta/scenes/<id>.json`; the format, fps and draft flag; the engine release
(`releases.go`) and `VideoRuntimeVersion`. The frame key is the clip key plus `t`. The cache is limited to 2 GB per
project (LRU).

Go constants (`internal/design/video_types.go`): `VideoSettingsFile`, `VideoScenesDir`, `VideoCacheDir`,
`VideoSceneClipsDir`, `VideoFramesDir`, `VideoRendersDir`, `VideoChaptersFile`, `VideoPublishedFile`,
`VideoRuntimeVersion = 1`, `VideoRendersKept = 3`, `VideoCacheMaxBytes`, `VideoRenderTabs = 2`,
`VideoRenderTimeout = 40m`, `VideoDraftCRF = 28`, `VideoFinalCRF = 18`, `VideoFrameJPEGQ = 92`,
`VideoLoadPerCPUPause = 1.5`; bounds `VideoFPS`, `VideoSecondsMin/Max`, `VideoSceneDurMin/Max`,
`VideoTransitionMsMax`, `VideoAutoMin`, `VideoMomentTail`, `VideoEndHold`, `VideoWordsPerSecond`.

### 2.2 Go types (`internal/design/video_types.go`)

- `VideoFormat` (`VideoLandscape "16:9"`, `VideoPortrait "9:16"`) with `VideoFormats`, `.Valid()`, `.Size(draft) (w, h)`,
  `.Slug()` (`16x9`/`9x16`) and `VideoPublishedName(f)` (`video.mp4` / `video-9x16.mp4`).
- `VideoSettings{V, Formats, FPS, Seconds *int, Voice VideoVoice, Subs}`, `DefaultVideoSettings()` (16:9, free length,
  subtitles on), `VideoVoiceNone`.
- `VideoTransition{Kind VideoTransitionKind, Ms}` (`VideoTransitionNone`, `VideoTransitionFade`),
  `VideoSceneMeta{V, Dur *int64, Transition *VideoTransition}`.
- `VideoBuildInFade/Rise/Pop`, `VideoBuildIns`.
- `VideoMoment{Block, Tpl *int, At int64, Out *int64, BuildIn string, Derived bool}`.
- `VideoScene{ID, Path, Title, Start, Dur, Auto, Transition, Moments, Words, Notes, Version, Blank, Keys map[VideoFormat]string}`.
- `VideoPublished{Formats map[VideoFormat]VideoPublishedFormat{Key, DurMs, At}}` (the published `video.json`).
- `VideoRenderInfo{Format, Published bool, Key *string, CurrentKey string, Fresh bool, DurMs *int64, At *string}`.
- `VideoRenderRequest{Format, Page *string, Draft}` (JSON `{format, page, draft}`).
- `VideoRenderJob{ID, Format, Scene *string, Draft, State DeckJobState, Progress 0..1, File *string, Error *string, At}`.
- `VideoCheckIssue{Scene, Format *VideoFormat, At *int64, Block *string, Code, Level VideoCheckLevel, Msg}`; levels
  `VideoCheckError`/`VideoCheckWarn`; codes `timer`, `random`, `clock`, `past-end`, `overflow`, `offscreen`,
  `small-text`, `unstable` (`VideoCheckTimer` …).
- `VideoState{Rev, Settings, Deck DeckSettings, Chrome, Ffmpeg, DurMs, Scenes, Comments []DeckComment, GuestResolved,
  Renders []VideoRenderInfo, Job *VideoRenderJob}`.
- `VideoAutoDur(lastMomentEnd int64, words int) int64` (D5).
- `DeckComment` gained, all `omitempty`: `View string` (`DeckCommentVideo = "video"`), `T0, T1 *int64`,
  `Format VideoFormat`, `Block string`, `Frame string`. A deck's comment JSON is byte-for-byte what it was.

The engine interface between WP2a and WP2b:

```go
type videoShot struct{ I int; T int64; JPEG []byte; Same bool }
// videoFrames opens the scene's board in a tab at f's size and seeks it to each of times (ms), calling each in order.
func (l *Library) videoFrames(ctx context.Context, tab *deckTab, artifact string, sc VideoScene, f VideoFormat, draft bool, times []int64, each func(videoShot) error) error
var videoFramesImpl = (*Library).videoFrames // WP2b tests swap in a fake
```

`Same`: nothing changed since the previous frame, and `JPEG` is then the previous frame's bytes.

### 2.3 Runtime routes (`cmd/runtime/routes_design_video.go`)

All registered from the file's own `init()`; `routes_design.go` is not touched. `{P}` is `platformAPI`. JSON routes
answer by method inside their handler. `routes_design_video_test.go` checks each path (GET, POST, PUT, PATCH) matches
exactly one route across the video, deck and design groups.

| Route | Handler | Role | Body / answer | Owner |
|---|---|---|---|---|
| `GET {P}/design/video?artifact=` | `Video` | view | `VideoState` | WP1 |
| `PUT {P}/design/video/settings` | `VideoSettings` | edit | `{artifact, settings:{formats?,subs?,seconds?}}` → `{settings}` | WP1 |
| `PUT {P}/design/video/scene` | `VideoScene` | edit | `{artifact, page, dur:ms\|null, transition:{kind,ms}\|null}` → `{scene}` | WP1 |
| `POST\|PATCH {P}/design/video/comments` | `VideoComments` | comment | POST `{artifact, page, t0, t1\|null, format, x\|null, y\|null, block, label, text}` → `DeckComment`; PATCH as the deck's | WP1 |
| `GET {P}/design/video/frame?artifact&page&at&format[&draft]` *(body)* | `VideoFrame` | view | `image/jpeg` | WP2a |
| `POST\|GET {P}/design/video/render` | `VideoRender` | POST edit, GET view | POST `{artifact, format, page?, draft}` → `VideoRenderJob`; GET `?artifact&id` | WP2b |
| `GET {P}/design/video/file?artifact&format` *(body)* | `VideoFile` | view | published mp4, as an attachment (Range) | WP2b |
| `GET /api/cli/design/video?project&what=state\|comments[&open=1]` | `CLIVideo` | view | `{project, state}` / `{project, comments}` | WP1 |
| `POST /api/cli/design/video/scene` | `CLIVideoScene` | edit | `{project, page(id\|file\|title), dur?, transition?}` → `{project, scene}` | WP1 |
| `GET /api/cli/design/video/frame?project&page&at[&format&strip=a:b:step&draft]` | `CLIVideoFrame` | view | `{frames:[{t, path}]}`, absolute jpg paths | WP2a |
| `POST /api/cli/design/video/check` | `CLIVideoCheck` | view | `{project, page?, format?}` → `{issues:[VideoCheckIssue]}` | WP2a |
| `POST\|GET /api/cli/design/video/render` | `CLIVideoRender` | edit / view | as the web route, with `project` | WP2b |

Until a handler is built it answers 501 `{error, code:"not-implemented"}` (`videoNotYet` / `videoNotYetBody`); a stub of
the engine returns `errVideoNotYet`.

### 2.4 Bridge between the player and a scene iframe

`web/app/next/features/designly/video/bridge.ts`; the same table goes in the header comment of `video-runtime.js`.

- **Host → scene:** `tk:video-seek {t}`, `tk:video-play {t, rate}`, `tk:video-pause`, `tk:video-hit {id, x, y}`.
- **Scene → host:** `tk:video-ready {moments:[{block, at, out|null}]}`, `tk:video-time {t}` (at most 4 per second),
  `tk:video-hit {id, block|null, rect|null}`, `tk:video-error {msg}`.
- The scene accepts a message only when `event.source === window.parent`; the host posts only to the frame's origin
  (`postVideo`) and reads with `readVideoMessage` (→ `{k:'ready'|'time'|'hit'|'error', …}`, null for anything else).
- **Headless API:** `window.tkVideo = {v:1, ready():Promise, seek(ms):Promise<{same:boolean}>, audit():Promise<issue[]>, moments()}`.

### 2.5 Wire and protocol

- **Go `wire`:** `wire.DesignVideo = "video"` is in `DesignKinds`. `DesignVideoFormat` (`DesignVideoFormats = ["16:9",
  "9:16"]`), `DesignlyVideo{Formats []DesignVideoFormat (1..2, no repeats), Seconds *int (15..300), Subs bool}`,
  `DesignlyCreate.Video *DesignlyVideo` (`omitempty`, only with kind video). Test: `internal/wire/designly_video_test.go`.
- **Schema `frames.json`:** `DesignKind` gains `video`; new `DesignVideoFormat`, `DesignlyVideo`;
  `DesignlyCreate.video`. Testdata `http.designlyLibrary.json` lists a video project.
- **TS `protocol/v2.ts`:** `DesignKind` gains `'video'`; `DesignVideoFormat`, `DESIGN_VIDEO_FORMATS`, `DesignlyVideo`,
  `DesignlyCreate.video?`. An older runtime refuses the field (strict decode), so the page sends `video` only for a video.
- **Web API `video/api.ts`:** `fetchVideo`, `putVideoSettings`, `putVideoScene`, `addVideoComment`,
  `resolveVideoComment`, `startVideoRender`, `videoRenderJob`, `videoFrameHref`, `videoFileHref`. Readers in
  `video/wire.ts` (`readVideoState`, `readVideoSettings`, `readVideoScene`, `readVideoComment`, `readVideoRenderJob`,
  `readVideoFormat`) follow `deck/wire.ts`: they never throw, a Go null slice reads as `[]`, a malformed item is left
  out, and a top level that is not a video reads as null (not read ≠ empty).

## 3. What WP0 settled where the plan left a choice

1. **Create.** `v2Designly.Create` refuses bad `video` settings before anything is made; for kind video it runs
   `InitDeck(deckInitOf(c))` then `InitVideo(videoInitOf(c))` and appends `videoLine(c.Video, cli, id)` to the task
   (`c.Video` may be nil: a page that sent no settings gets the defaults). `kindLine(wire.DesignVideo)` returns
   `videoKindLine()`. `videoInit`, `videoInitOf`, `videoKindLine`, `videoLine` live in
   `cmd/runtime/v2_designly_video.go` (WP5 writes the texts; the two `*Init*` helpers are done).
2. **Settings model in `video.go`** (WP1's file, written by WP0): `IsVideo`, `ValidateVideoSettings`,
   `ReadVideoSettings` (a project without the file is a 404 `DeckError`, not defaults: the file is what makes a video),
   `WriteVideoSettings` (formats put in fixed order, then validated), `VideoInit{Formats, Seconds, Subs}`,
   `BuildVideoSettings`, `InitVideo`. WP1 adds the rest of the model here.
3. **Keys belong to the render.** `VideoSceneKey(id, sc, f, draft)` is in `videorender.go` (WP2b), as are
   `VideoRenders(id, settings, scenes) []VideoRenderInfo`, `VideoRunningJob(id) *VideoRenderJob`,
   `StartVideoRender(id, VideoRenderRequest)` and `VideoRenderJobOf(id, job)`. WP1 calls them to fill `VideoScene.Keys`,
   `VideoState.Renders` and `VideoState.Job`; WP2b owns their bodies (and the hash cache keyed on path, mtime, size).
4. **Check entry point:** `VideoCheck(ctx, id, page *string, f *VideoFormat) ([]VideoCheckIssue, error)` in
   `videocheck.go` (WP2a).
5. **Nullable instead of empty** where "none" is a real state: `VideoRenderInfo.Key/DurMs/At`, `VideoCheckIssue.Format`
   (null: the static lint, every format), `.At`, `.Block`. `DeckComment.X/Y` stay numbers (0 when a video comment has
   no point; the POST takes `x|null`).
6. **`DesignlyVideo.Formats` is an enum list** (`DesignVideoFormat`), not `[]string`, so the schema and the closed-list
   tests check it.
7. **Web shared types** (`video/types.ts`) beyond the runtime's shapes: `IVideoComment = IDeckComment + {video:
   IVideoCommentAt | null}` (null for a comment made on the board, not on a time), `IVideoCommentDraft`,
   `TVideoSettingsPatch`, `IVideoRange{t0, t1}` (ms of the whole video), `VIDEO_SOURCE` (`live`/`mp4`), `IVideoPick`,
   `IVideoCommentTarget`, `VIDEO_SIZE`, `VIDEO_SECONDS_CHOICES = [null, 15, 30, 60, 180]`.
8. **Store** (`stores/video.ts`): `useVideo`, `setVideo` (an older `rev` is ignored), `changeVideo`, `putVideoSceneLocal`
   (does not recompute starts: durations are the runtime's), `putVideoSettingsLocal`, `putVideoComment`,
   `putVideoGuestResolved`, `putVideoJob`, `dropVideo`. A video not read yet has no entry.
9. **Placeholders with fixed props** (additive changes only): `IVideoViewProps` (`video-view.tsx`, the deck host's
   props plus `videoError`; renders `fallback`, the site view), `IVideoPlayerProps`, `IVideoTimelineProps`,
   `IVideoCommentsProps`, `IVideoCreateProps`/`IVideoCreateInput` and `VIDEO_NEW_DRAFT = 'design:new-video'`
   (`video-create.tsx`), `IGuestVideoProps` (`guest/guest-video.tsx`, renders `GuestDeck` until WP4 lands). The view
   holds the shared state (format, playhead, range, loop, source, comment target) and passes it down.
10. **Switches.** `designly-site.tsx` builds one host-props object for a deck and a video (`kindView()`, no nested
    ternary); `kind === 'video'` → `<DesignlyVideo>`. `designly-home.tsx`: `DESIGN_KIND.video`, icon `clapperboard`
    (added to `styles/icons.css`), `onVideo`. `bindings/designly.tsx` carries the typed brief into `VIDEO_NEW_DRAFT`
    and goes to `ROUTE.videoNew` (`/designly/new/video`; `routes.ts`, `tabs.tsx`, `shell.tsx` mount
    `designly-video-new.tsx`). `guest-app.tsx`: `GuestKind` picks `GuestVideo` when `kind === 'slides'` and
    `deck.type === 'video'`.
11. **Guest config** (`guest-config.ts`): `IGuestDeck.type` (`GUEST_DECK_TYPE.slides|video`, `slides` when absent),
    `video.formats` (valid ones, in order; `[]` for a deck's recording) and `video.durMs` (null when absent).
12. **Locales:** `next-video-{player,timeline,shell,create,guest}.json`, keys `next.video.<component>.<name>`, sorted,
    seeded with a few texts each. `next-shell.json` gained `next.designly.{hint,kinds,kindsDesc,units}.video` (WP0).
13. **CSS:** `styles/video-{player,timeline,shell,guest}.css`, one per package, registered in `order.ts` after
    `deck-share.css` in that order; the guest page (`guest/main.tsx`) imports `video-player.css` and `video-guest.css`.
14. **CLI:** `internal/hlcli/design.go` routes `design video …` to `designVideo` in `internal/hlcli/design_video.go`
    (WP5), which answers a usage error until built.

## 4. File ownership

No two packages write the same file. Shared files are WP0's; later changes go through the lead.

| Shared file | Single editor |
|---|---|
| `deck_types.go`, `wire/designly.go`, `frames.json`, `protocol/v2.ts`, `v2_designly.go`, `hlcli/design.go`, `designly-site.tsx`, `designly-home.tsx`, `routes.ts`, `shell.tsx`, `tabs.tsx`, `designly.tsx`, `guest-app.tsx`, `guest-config.ts`, `order.ts`, `guest/main.tsx`, `icons.css`, `next-shell.json`, `video/{types,wire,api,bridge}.ts`, `stores/video.ts`, `bindings/designly-video.tsx`, `video_types.go`, `routes_design_video.go` | WP0 (later changes go through the lead) |
| `server.go` | WP2a |
| `deck.go` | WP1 |
| `public_deck.go` | WP4 |
| `videorender_routes.go` | WP2a and WP2b, separate sections marked with banners |
| CHANGELOG `[Unreleased]` | every package adds one line; the lead resolves conflicts |

A package that needs a new field in a shared type asks for it; additive reader fields may be added by the package that
serves them, with a test.

| WP | Owns (fill or create) | Shared, own part only |
|---|---|---|
| WP1 video model backend | `internal/design/video.go` (state, rev, settings PUT, scene meta, comments; keep WP0's helpers), new `video_scenes.go` (the one module that reads time from the board source; uses `VideoAutoDur`), `video_routes.go`, `video_cli.go`, `video_test.go` | `deck.go` (`DeckCommentSpec`/`AddDeckComment` pass the time fields; `0 ≤ t0 ≤ t1 ≤ scene.Dur`, format enabled) |
| WP2a engine, scene runtime, frames, check | `internal/design/texts/video-runtime.js`, `videoshoot.go` (`videoFrames`), `videocheck.go` (`VideoCheck`), `videoshoot_chrome_test.go`, `videocheck_test.go` | `server.go` (`withClient` adds `<script src="/__lib/video-runtime.js">` only when `IsVideo`), `videorender_routes.go` WP2a section (`VideoFrame`, `CLIVideoFrame`, `CLIVideoCheck`) |
| WP2b render pipeline, jobs, publish | `videorender.go` (`VideoSceneKey`, `VideoRenders`, `StartVideoRender`, `VideoRenderJobOf`, `VideoRunningJob`, the pipeline), `videorender_test.go`, `videorender_ffmpeg_test.go` | `videorender_routes.go` WP2b section (`VideoRender`, `VideoFile`, `CLIVideoRender`) |
| WP3a live player and stage | `video/video-player.tsx` (keep `IVideoPlayerProps` additive), `video/video-stage.tsx`, `video/video-clock.ts`, `video/use-video-keys.ts`, tests | `styles/video-player.css`, `next-video-player.json` |
| WP3b timeline and comments | `video/video-timeline.tsx`, `video/timeline-model.ts`, `video/video-comments.tsx`, `video/use-video-comments.ts`, `video/comments-model.ts`, `video/chat-context.ts`, tests | `styles/video-timeline.css`, `next-video-timeline.json` |
| WP3c shell and create | `video/video-view.tsx` (replace the placeholder body, keep `IVideoViewProps` additive), `video/video-bar.tsx`, `video/video-render.tsx`, `video/video-create.tsx` (keep `VIDEO_NEW_DRAFT`), `bindings/designly-video-new.tsx` (body), tests | `styles/video-shell.css`, `next-video-{shell,create}.json` |
| WP4 share and guest | `internal/design/public_deck.go` (`publicKind`, `publicDeckOf` `type/formats/durMs`, `publicMedia` 9:16), `public_deck_test.go`, `guest/guest-video.tsx`, `video/share-view.ts`, tests | `styles/video-guest.css`, `next-video-guest.json` |
| WP-G gateway (llm-platform) | `deploy/ticksly/sinopia-gateway.mjs` (`MEDIA_TYPE['video-9x16.mp4']` gated by `view.video`), its tests | — |
| WP5 agent CLI and guide | `internal/hlcli/design_video.go`, `internal/hlcli/help.go` (design section, `help design video`), `cmd/runtime/v2_designly_video.go` (`videoLine`, `videoKindLine`), `internal/design/texts/guide.md`, `guide.ru.md` («Video (kind video)»), `guide.go` (`guideVersion` 8 → 9), tests | — |
| WP6 e2e | `web/e2e/video.spec.ts`, `web/e2e/video-rig.ts` | — |

Gates every package runs before handing back: `nice go build ./... && nice go test ./internal/wire ./cmd/runtime
./internal/design -run 'Designly|Route|Kind|Video'`, and in `web/`: `nice pnpm vitest run app/next/protocol
app/next/features/designly/video`, `nice pnpm typecheck`, `nice pnpm lint` on the touched files. Heavy commands under
`nice -n 19 ionice -c3`.
