# Native components (clevos / Relay)

**Status:** Principle locked · Notepad dual-ship in Phase 11 · Finder Pass A landed  
**Related:** [`../PHASES.md`](../PHASES.md) Phase 11 · Phase **15** Finder · [`../VISION.md`](../VISION.md) · [`FINDER.md`](FINDER.md) · [`FINDER_SEARCH.md`](FINDER_SEARCH.md) · [`MUSIC_LIBRARY.md`](MUSIC_LIBRARY.md) · [`MUSIC_PLAYBACK.md`](MUSIC_PLAYBACK.md) · [`SCHEDULER.md`](SCHEDULER.md)

## Principle

| Layer | Responsibility |
|-------|----------------|
| **CleverScript tips** | Orchestration, layout, SI chrome, light UI, wiring |
| **Native components** | Heavy or latency-sensitive surfaces that must feel OS-fast |

Do **not** implement full text editors or video pipelines in CleverScript. Tip chrome across hosts aims for **experience recognition** (same designed UI/UX for a given mode), not pixel match — [`../VISION.md`](../VISION.md) § Cross-platform UI.

## Surface map

| Surface | Native form | CleverScript / host role |
|---------|-------------|-------------------------|
| Video / media (web + mobile) | Platform native player; **WebView theater = Settings alternate only** on Android | Tip chrome, playlists |
| **Weather (Android/TV)** | Compose `WeatherView` (Open-Meteo) — **required** | Home widget/card; never WebView weather. Location: optional one-shot **Approximate/COARSE** + **0.1° snap** (~11 km) before prefs/API; denial → manual city. Never FINE / continuous / IP-geo default. |
| **Map (Android)** | Compose `MapView` when available; else **disabled** | Forecast/detail; never fake map |
| **SI panel (Android)** | **Native default**; Clevertree room **WebView SI = Settings alternate** | Console/Chat SI; tabs + Markdown recognition |
| Notepad (OS) | Local OS binary `clevos-notepad` | Launcher / catalog / WM entry |
| Notepad (web) | Custom element `<clevos-notepad>` + **WASM** (same core) | Home tile, WM in-document mount |
| Inbox (OS) | Local OS binary `clevos-inbox` | Launcher / catalog / WM entry |
| Inbox (web) | Custom element `<clevos-inbox>` + **WASM** (same core) + widget | Home tile, Fleet hook, WM mount |
| Inbox (OS) | Local OS binary `clevos-inbox` (thin egui shell) | Launcher / catalog / WM entry |
| Inbox (web) | Custom element `<clevos-inbox>` + **WASM** (same core); widget `<clevos-inbox-widget>` / `clevosInboxWidget.mount` | Home tile, WM mount, Fleet hook unread chip |
| **Finder** | Native **virtualized file list** (OS/WASM CE scaffold) | Chrome, sidebar, path bar, git/IPFS badges |
| **Music catalog** | Gateway SQLite index rebuilt from the thin `clevos-music` repo | Search chrome. Rows are links, not audio bytes. A `music.youtube.com/playlist` row is handed to the external app; it is not fetched as an in-page playlist |
| **Playlist engine** | Android `ACTION_VIEW`: on TV prefer `com.google.android.youtube.tvmusic`; use `com.google.android.apps.youtube.music` when that package is installed; otherwise the system resolver (Chrome is an acceptable fallback). No iframe. The WebView does not load `intent:` or other unknown schemes | Tip chrome, queue, `play` / `stop` via `invokeAction`. Play leaves ClevOS for that app |
| **Scheduler** | OS clock (Android `setAlarmClock`, Linux systemd user timer, Windows Task Scheduler). `ScheduleFireReceiver` only brings the shell forward; it does not open YouTube | Day desk on the home the device renders: four blocks from `hooks/client/schedules/day.md` (10:00 Ambient, 13:00 Casual, 19:00 Ambient, 23:00 Sleep; `stop` omitted). Shell templates mount the same file when they are the page |
| Future heavy apps | Native binary and/or WASM CE | Same split |

**Profile D:** tip-host WebView as OS desktop is **forbidden**. See [`ANDROID_ONE_TO_ONE.md`](ANDROID_ONE_TO_ONE.md) · [`PROFILE_D_ANDROID.md`](PROFILE_D_ANDROID.md).

## Finder hybrid

| Piece | Owner |
|-------|-------|
| Window chrome, sidebar labels, path bar, SI panels | CleverScript / static shell chrome |
| Scrollable directory rows (thousands of entries) | Native virtualized list (`<clevos-finder-list>` scaffold) |
| Git status badge | Host/`libgit2` or GitFS metadata → props on list rows |
| IPFS badge | `.ipfs.json` pointers → CID resolve via local IPFS |

Contract: [`SHELL_HOOK.md`](SHELL_HOOK.md) · stub UI [`../tips/clevos-stubs/finder/`](../tips/clevos-stubs/finder/) · CE [`../tips/clevos-home/assets/clevos-finder-list-element.js`](../tips/clevos-home/assets/clevos-finder-list-element.js) (synced → `web/assets/`).

**Finder open / associations (skeleton):** `clevos-associations.js` — click mode (`clevos.finder.clickMode`), MIME defaults (`text/plain` + `text/markdown` → Notepad), Open with… chooser. Notepad open hook: WM `/notepad/?ticket=` + `sessionStorage` ticket, or `postMessage` `{ type: 'clevos:open-file', name, path, text, mime }`. Markdown: shared singleton `clevos-markdown.js` + dual-mode Notepad — [`MARKDOWN.md`](MARKDOWN.md). Full Finder + search plan: [`FINDER.md`](FINDER.md) · [`FINDER_SEARCH.md`](FINDER_SEARCH.md) (Pass A owns open; Passes B–E add index/history/network — do not fork open paths).

## Inbox dual-ship

Shared Rust crate: [`../native/clevos-inbox`](../native/clevos-inbox) — multi-origin boxes + All filter; MCP `mail_*` / relay-ops; IRC-gated Bearer via Identity / `!mcp allow`. Widget: [`../tips/clevos-home/assets/components/inbox/clevos-inbox-widget.js`](../tips/clevos-home/assets/components/inbox/clevos-inbox-widget.js).

## Notepad dual-ship

Shared Rust crate: [`../native/clevos-notepad`](../native/clevos-notepad)

```mermaid
flowchart LR
  core[clevos_notepad_core]
  core --> bin[clevos-notepad_binary]
  core --> wasm[notepad_wasm]
  wasm --> ce["clevos-notepad_CE"]
  home[clevos-home] --> bin
  home --> ce
```

| Target | Artifact |
|--------|----------|
| Linux OS | `cargo build -p clevos-notepad --bin clevos-notepad` → `target/.../clevos-notepad` |
| Web | `scripts/build-notepad-wasm.sh` → [`../tips/clevos-home/assets/components/notepad/wasm/`](../tips/clevos-home/assets/components/notepad/wasm/) + [`../tips/clevos-home/assets/components/notepad/clevos-notepad-element.js`](../tips/clevos-home/assets/components/notepad/clevos-notepad-element.js) |

Static HTML/textarea Notepad is a **preview stub** until WASM CE is loaded.

## Inbox dual-ship

Shared Rust crate: [`../native/clevos-inbox`](../native/clevos-inbox) — `InboxState` (messages, status/box filters, selection, dirty flags).

| Target | Artifact |
|--------|----------|
| Linux OS | `cargo build --manifest-path native/clevos-inbox/Cargo.toml --bin clevos-inbox` |
| Web | `native/clevos-inbox/build-wasm.sh` → [`../tips/clevos-home/assets/components/inbox/wasm/`](../tips/clevos-home/assets/components/inbox/wasm/) + [`../tips/clevos-home/assets/components/inbox/clevos-inbox-element.js`](../tips/clevos-home/assets/components/inbox/clevos-inbox-element.js) |
| Widget | [`../tips/clevos-home/assets/components/inbox/clevos-inbox-widget.js`](../tips/clevos-home/assets/components/inbox/clevos-inbox-widget.js) — unread + latest subject; opens `/inbox/` via `clevosWM.open` / `clevos:open-app` |

Mail data: Clevertree MCP `mail_list` / `mail_read` / `mail_mark_*` (same as SI `<ct-mail>`), with relay-ops `GET /api/mail/list` fallback. Box chips = All + per-origin/domain present in the list.

## Component catalog

Iterable apps + widgets + CE + natives: [`COMPONENTS.md`](COMPONENTS.md) · tip [`components.json`](../tips/clevos-home/components.json) · CleverScript `@relay/components` (in-memory, lazy seed). `apps.json` remains a static fallback for app tiles.

## `apps.json` launch contract

```json
{
  "id": "notepad",
  "title": "Notepad",
  "href": "/notepad/",
  "icon": "/assets/ux-kit/assets/app-tiles/notepad-dark.svg",
  "native": "clevos-notepad",
  "nativeHref": "native:clevos-notepad"
}
```

Inbox uses the same contract (`id: "inbox"`, `href: "/inbox/"`, `native: "clevos-inbox"`).

| Field | Meaning |
|-------|---------|
| `href` | Web / WM mount path (WASM CE in window body) |
| `native` | Binary / app id for OS host |
| `nativeHref` | Optional `native:` URI for shell hosts |

**Profile C (browser):** always open `href` (WASM).  
**OS / tip-host with bridge:** if `window.clevosHost.launchNative` exists, prefer `native`; else `href`.  
**Ubuntu Device apps:** `clevos-host-bridge` (`127.0.0.1:8765`) + `clevos-host-bridge.js` sets `clevosHost.launchNative` for `.desktop` ids (`native:desktop:…`) — [`PROFILE_C_UBUNTU.md`](PROFILE_C_UBUNTU.md).  
**Desktop file:** [`../scripts/clevos-notepad.desktop`](../scripts/clevos-notepad.desktop).

## clevertree-components (Music, Chat)

Native components built outside this repo in [clevertree-components](https://github.com/paradigm-threat/clevertree-components): `clevertree-music`, `clevertree-chat` and `clevertree-notepad` for Windows, macOS and Linux, plus the Android APK (three launcher icons: Music, Chat, Notepad) and AARs. `clevertree-music` on desktop is a Tauri window that renders the same web `<ct-music>` UI (vendored from `web/assets/components/music` by clevertree-components' `scripts/sync-music-ui.sh`, so edit the web source and re-sync) over a native audio engine that handles LAN cast, the 432 Hz retune, the offline cache and OS media controls; on Linux the web view is the system WebKitGTK, never Chromium. Chat and Notepad stay native egui. Each is a standalone app with its own icon, registered with the OS, so it runs without ClevOS as the shell. Catalog entries `music`, `chat-native` and `notepad-native` (`kinds` include `native-app`; `href` = `nativeHref` = `clevertree://component/<tag>`, `external: true`) are copied from that repo's `schemas/components.json` (`notepad` there is `notepad-native` here, because `notepad` is already ClevOS's own `clevos-notepad` entry). Keep all the copies identical: `web/`, `tips/clevos-home/` (`tips/clevos-shell` is a symlink to it) and `android/clevos/app/src/main/assets/`.

| Host | How it gets the components |
|------|----------------------------|
| Desktop | The clevos desktop repo pins a release in `components.version.json`. Its installers verify sha256 and register `clevertree://`. Here: `scripts/install-native-components.sh`, which delegates to a sibling `../clevos` checkout or its latest release. Details: clevos `docs/NATIVE_COMPONENTS.md` |
| Android | Side-by-side APK `chat.clevertree.components`, opened by `ComponentLaunch` via `clevertree://component/<id>`. Install the pinned APK with clevos `scripts/android/fetch-clevertree-components.sh --adb-install`. A bundled flavor would consume the pinned Maven zip (`--maven`); see the clevos doc |

## Video policy

Movies / fan-edits stay on **native** platform players. See [`../tips/clevos-home/MOVIES.md`](../tips/clevos-home/MOVIES.md).
