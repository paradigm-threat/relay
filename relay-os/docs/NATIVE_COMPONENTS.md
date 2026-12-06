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
| **Finder** | Native **virtualized file list** (OS/WASM CE scaffold) | Chrome, sidebar, path bar, git/IPFS badges |
| **Music catalog** | Gateway SQLite index rebuilt from the thin `clevos-music` repo | Search chrome. Rows are links, not audio bytes |
| **Playlist engine** | Platform player and external YouTube Music / YouTube app | Tip chrome, queue, `play` / `stop` via `invokeAction` |
| **Scheduler** | OS clock (Android `setAlarmClock`, Linux systemd user timer, Windows Task Scheduler) | `<ct-schedule>` in Markdown. One registrar |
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
| Web | `wasm-pack` / `wasm-bindgen` → [`../web/assets/notepad-wasm/`](../web/assets/notepad-wasm/) + [`../web/assets/clevos-notepad-element.js`](../web/assets/clevos-notepad-element.js) |

Static HTML/textarea Notepad is a **preview stub** until WASM CE is loaded.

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

| Field | Meaning |
|-------|---------|
| `href` | Web / WM mount path (WASM CE in window body) |
| `native` | Binary / app id for OS host |
| `nativeHref` | Optional `native:` URI for shell hosts |

**Profile C (browser):** always open `href` (WASM).  
**OS / tip-host with bridge:** if `window.clevosHost.launchNative` exists, prefer `native`; else `href`.  
**Ubuntu Device apps:** `clevos-host-bridge` (`127.0.0.1:8765`) + `clevos-host-bridge.js` sets `clevosHost.launchNative` for `.desktop` ids (`native:desktop:…`) — [`PROFILE_C_UBUNTU.md`](PROFILE_C_UBUNTU.md).  
**Desktop file:** [`../scripts/clevos-notepad.desktop`](../scripts/clevos-notepad.desktop).

## Video policy

Movies / fan-edits stay on **native** platform players. See [`../tips/clevos-home/MOVIES.md`](../tips/clevos-home/MOVIES.md).
