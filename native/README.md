# Harnessly native app

A native desktop app for Harnessly written in Rust on [Tauri 2](https://v2.tauri.app). The window shows the same web
interface as the browser, served by the runtime or hub you connect to, so it looks and behaves exactly like the site.
The shell around it is small: it starts in under a second and uses the system's web view (WKWebView on macOS, WebView2
on Windows, WebKitGTK on Linux) instead of shipping a browser.

It is the only desktop shell: the Electron app that came before it is gone, and its config file
`~/.harnessly-desktop/config.json` is read as it was.

## What it does

- **Which server**: `HARNESSLY_DESKTOP_URL` if set; else the saved remote server; else a local runtime that answers on
  `HARNESSLY_DESKTOP_PORT` (default 8022), started from `HARNESSLY_RUNTIME_BIN` when none runs; else a connect page
  with the recent servers. «Switch Server…» (⇧⌘K on macOS) brings the connect page back.
- **Links**: every http(s) page stays in the window (sign-in through an identity provider works). The system handles
  `http:`, `https:` and `mailto:` links from `external.open` and popups.
- **Bridge** (`src/bridge.js`, `window.harnessly` of the top frame): the contract of
  [`bridge/schema.json`](bridge/schema.json) (HRN-1898). `ready()` answers the protocol, the shell (kind, version, os,
  arch) and the methods and events it has; `has(name)` tells whether one is here; `call(method, params)` runs one:
  `external.open`, `files.path` (the path of a file dragged in from Finder or Explorer; on macOS read from the drag
  pasteboard), `system.resources` (CPU and memory of the app and its web views), `notify.show` (only while no window of
  the app is focused), `window.new`, `window.close` (⌘W), `dock.badge`, `app.locale`, `app.theme`,
  `updates.check`, `browser.pane.*` (sites of the right pane's browser tab in a web view of the window); `on(event, cb)`
  follows `notify.action` (a click brings back the window that showed it) and `browser.pane`. App commands check
  the currently connected server. Switching servers uses the bundled connect page. HRN-1899 added `notify.show.v2` (with the chat or page the notification is about: a click
  brings the window back and the page gets `notify.open` with them, so it opens that chat), `updates.install`,
  `tray.status`, `device.token.set|get|clear` and the events `chat.open` and `quick.prompt`.
- **Browser pane**: `browser.pane.open.v2` accepts a tab, web address and bounds. The pane supports navigation, history
  and resizing. Agent-controlled browsing uses the runtime's browser.
- **Menu bar (tray)**: an icon with how many chats work and how many wait for the person (on macOS the number waiting
  stands beside it), up to 8 chats to open (`tray.status` from the page; a pick reaches it as `chat.open`), «Open»,
  «Quick Prompt…», «Check for Updates» or «Restart to Update», «Quit».
- **Quick prompt hotkey**: Alt+Space (CommandOrControl+Shift+Space when another app holds it) brings the window to front
  on a new chat's prompt (`quick.prompt`). `quickPromptHotkey` in the config names another one; `""` turns it off.
- **Keychain**: `device.token.*` keeps the device token in the system's credential store (macOS Keychain, Windows
  Credential Manager; service `ru.harnessly.desktop`), never in a file. Linux and iOS do not have these methods.
- **Updates**: a release build checks the feed 3 s after the start and every 6 hours, downloads a newer version in the
  background and installs it on quit or on «Restart to Update» (`updates.install`). The feed is `latest.json` of the
  `desktop-latest` release, its packages signed with the key whose public half is `DEFAULT_PUBKEY` in `src/updates.rs`;
  `HARNESSLY_UPDATE_URL` and `HARNESSLY_UPDATE_PUBKEY` name another feed. The private half and its password are in
  OpenBao `infra/harnessly/desktop-updater` and in the repository's `TAURI_SIGNING_PRIVATE_KEY(_PASSWORD)` secrets.
- **Windows**: size, position, maximized and full-screen state are kept; a position off every display is dropped; new
  windows cascade. On macOS closing the last window keeps the app in the Dock.
- **Deep links** `harnessly://open/<path>` when `deepLinks` is on in the config or `HARNESSLY_DESKTOP_DEEPLINKS=1`.

## The bridge contract

The interface comes from the server, so the shell is released rarely; the page and the shell meet on one schema,
`bridge/schema.json`:

- the page asks for a capability (`has('notify.show')`), never for a shell version, and keeps its browser way for when it
  is missing; it calls the shell only through `web/app/next/lib/native` (typed from the schema by
  `node tools/native-bridge.mjs --write`);
- the server's manifest (`web/app/next/lib/native/manifest.ts`, shipped with the page) turns a capability off for every
  shell (`disabled`) and names the oldest shell each kind may be (`minShell`): an older one is asked to update;
- the schema only grows: a changed method gets a new name (`browser.open.v2`), the old one lives while shells call it;
- CI (`web-lint`) runs `node tools/native-bridge.mjs`: the generated types are current, the bridge's tables name only
  what the schema has, the page has no `electronAPI` or Tauri internals, and nothing of the schema went away since the
  base of the change.

A new method: add it to the schema, regenerate, implement it in the `/* schema:methods */` table of `src/bridge.js`
(and a Tauri command with its permission in `build.rs` and `lib.rs`), then use it in the page behind `has()`.

## Build

You need Rust (stable) and, on Linux, WebKitGTK:

```sh
sudo apt-get install libwebkit2gtk-4.1-dev libsoup-3.0-dev librsvg2-dev   # Debian, Ubuntu
cargo install tauri-cli --version "^2" --locked
cd native
cargo test                                   # the logic: config, links, deep links, windows, local runtime
cargo tauri dev                              # run it
cargo tauri build                            # installers in target/release/bundle/
cargo tauri build --target universal-apple-darwin --bundles dmg   # one .dmg for Apple silicon and Intel
```

`cargo run` works too (without the installers).

The GitHub workflow `.github/workflows/native.yml` builds the .dmg, .msi/.exe, .deb and .AppImage on every change of
`native/` and on demand (Actions → native → Run workflow); they are the run's artifacts. Each build is version
`0.2.<run number>`. A build of main also publishes them with the signed update packages: the release
`desktop-v<version>` and the rolling `desktop-latest` (the same files and `latest.json`, the app's feed; «Обновите
приложение» in the page links to it). Neither is the repository's latest release, which stays the runtime's.

### macOS signing

With the repository secrets `APPLE_CERTIFICATE` (the «Developer ID Application» .p12, base64),
`APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY` («Developer ID Application: … (TEAMID)»), `APPLE_ID`,
`APPLE_PASSWORD` (an app-specific password of that Apple ID) and `APPLE_TEAM_ID` the workflow signs the app with the
Developer ID and notarizes it, and the .dmg opens without a question. They are kept in OpenBao `infra/apple/developer-id`.

Without them the .dmg is signed ad hoc. The first time, macOS says the app «cannot be opened»: open System Settings →
Privacy & Security → «Open Anyway», or run

```sh
xattr -dr com.apple.quarantine /Applications/Harnessly.app
```

## Mobile

Tauri 2 builds the same crate for iOS and Android (`src/lib.rs` is the mobile entry point; the local runtime and the
single-instance lock are desktop only):

```sh
cargo tauri ios init && cargo tauri ios dev       # Xcode on a Mac
cargo tauri android init && cargo tauri android dev   # Android SDK and NDK
```

### iOS (HRN-1903)

The iOS app is `ru.harnessly.app` (`tauri.ios.conf.json`). The Xcode project is generated, not kept:
`cargo tauri ios init --ci && python3 ios/prepare.py` (the second adds the push entitlement). CI: the GitHub workflow
`ios.yml` builds it for the simulator on every change of `native/`, and from main uploads a signed build to TestFlight
when the repository has the App Store Connect key (`APPLE_API_KEY_P8`, `APPLE_API_KEY`, `APPLE_API_ISSUER`,
`APPLE_DEVELOPMENT_TEAM`).

Push goes the way of a browser's Web Push, with Apple's service at the end:

1. the plugin `plugins/push` (Swift) asks for notifications and gets the device token; the page reads it with
   `push.token` and saves it with `POST /api/push/subscribe {apns: {env, token}, deviceId, machine}`: the runtime keeps
   it as a subscription with the endpoint `apns:<env>:<token>`;
2. a notification for that device goes from the runtime to its agent (`POST /push/apns`, the local token), the agent
   sends it to its hub over the link (`push.apns`), and the hub signs it with the developer account's key and sends it
   to Apple; Apple's status comes back (`push.apns.result`), and a gone token (410) drops the device as in Web Push;
3. a tap opens the app with the notification's `tabId`, and the page opens that chat (`push.open`).

The hub's key: `HUB_APNS_KEY` (the .p8 text, or `HUB_APNS_KEY_FILE`), `HUB_APNS_KEY_ID`, `HUB_APNS_TEAM_ID`,
`HUB_APNS_TOPIC` (default `ru.harnessly.app`). Without the key the hub answers 501 and nothing is sent; a machine may
send 120 notifications a minute.

## Not done yet

- the Developer ID certificate itself: until the `APPLE_*` secrets are in the repository the .dmg is signed ad hoc;
- the page does not keep a device token yet: `device.token.*` waits for the hub's device sign-in in the app;
- `getPathForFile` on Windows and Linux answers an empty path (the page then uploads the file's bytes, as in a
  browser).
