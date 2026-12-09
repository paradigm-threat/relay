# Shell hook (ClevOS default client route)

**Status:** Phase 12  
**Related:** [`GIT_DESKTOP.md`](GIT_DESKTOP.md) · [`USER_HOME_REPO.md`](USER_HOME_REPO.md) · [`PROFILE_C_UBUNTU.md`](PROFILE_C_UBUNTU.md) · [`IPFS.md`](IPFS.md) · [`NATIVE_COMPONENTS.md`](NATIVE_COMPONENTS.md) · [`FINDER.md`](FINDER.md) · [`KEYBOARD.md`](KEYBOARD.md) · [`CLEVOS_UX_CHATGPT_PROMPT_SURFACES.md`](CLEVOS_UX_CHATGPT_PROMPT_SURFACES.md)

**Display name:** **ClevOS**. Package/URLs stay lowercase (`net.clevertree.clevos`, `clevos.app`).

## Default route

ClevOS is the **default Relay client hook** for the fullscreen OS surface:

`RELAY_PUBLIC_PRESET_REMOTE_HOOK` → `{base}/hooks/client/get.jsx`

Same mechanism as [relay-client-web](../../relay-client-web/README.md). The tip that owns this route is **`tips/clevos-home`** (product name **clevos-shell**; path kept for deploy continuity).

| Host | Behavior |
|------|----------|
| Profile C / static `web/` | [`web/index.html`](../web/index.html) is the **static fallback shell**; hook tip is the preferred live route when a tip host is present |
| Desktop / tip-host | Loads `hooks/client/get.jsx` fullscreen |
| **Profile D Android/TV** | **Native Compose** home (Nova / leanback) — **not** park WebView tip-host ([`PROFILE_D_ANDROID.md`](PROFILE_D_ANDROID.md) · [`ANDROID_ONE_TO_ONE.md`](ANDROID_ONE_TO_ONE.md)) |
| Hook fail | Host shows static shell + optional “Recovered shell” banner ([fallback contract](#fallback-contract)) |

## Presentation profiles (three-surface UX)

**Web / desktop tip-host:** `get.jsx` routes via `?profile=` / UA:

| Profile | Template | Metaphor |
|---------|----------|----------|
| `web-default` | [`hooks/client/templates/web-default/`](../tips/clevos-home/hooks/client/templates/web-default/) | Desktop WM + taskbar Console pin |
| `android-device` | Kit + CS templates (design SoT) | Nova-like — **shipped on device as Compose**, not WebView |
| `android-tv` | Kit + CS templates (design SoT) | Leanback — **shipped on TV as Compose**, not WebView |

Static park may still use [`clevos-profile.js`](../tips/clevos-home/assets/clevos-profile.js) for Profile C demos. Brand mark: **A-M01 Relay C** ([`CLEVOS_ICON_KIT.md`](CLEVOS_ICON_KIT.md)). Android APK does **not** load the park as the OS desktop.

## Tip layout

```
tips/clevos-home/           # aka clevos-shell
  hooks/client/get.jsx      # default OS route → profile templates
  hooks/client/templates/   # android-tv | android-device | web-default
  hooks/client/theme.yaml   # StyleContext / themed-styler
  apps.json              # static app-tile fallback
  components.json        # unified catalog seed → @relay/components (in-memory)
  hooks/client/chrome/      # status, dock, wallpaper — CS modules
  apps/ console/ si-chat/ finder/ …
  assets/                   # clevos-wm + clevos-profile + surfaces CSS + ux-kit
  assets/ux-kit/surfaces/   # validated ChatGPT surface kits (v1.1.1+)
  fallback/
  index.html                # static fallback SPA shell (source for web/)
```

## Overlay merge

| Layer | Path | Role |
|-------|------|------|
| System | tip repo (`tips/clevos-home`) | Product shell; replaceable by update |
| User shell | `~/.clevos/shell/` (**git repo**) | Overlay; user wins style/layout; system wins `required` safety keys |
| User home tip | `~/.clevos/home/` (**git tip**) | Portable experience: Fleet hook, pins, IPFS pointers — [`USER_HOME_REPO.md`](USER_HOME_REPO.md) |

Init overlay: [`scripts/ensure-shell-overlay.sh`](../scripts/ensure-shell-overlay.sh).  
Init home tip (+ desktop + shell): [`scripts/ensure-user-home-repo.sh`](../scripts/ensure-user-home-repo.sh).

**Fleet wallpaper hook:** [`web/assets/clevos-fleet-hook.js`](../web/assets/clevos-fleet-hook.js) — mesh log = IRC `#relay` only; embeds Inbox widget. No Fleet HTML UI.

Live CS edit watches the overlay (and tip) → invalidate module map → re-run `get.jsx`. See [Live reload](#live-reload).

## Fallback contract

1. Prefer running `hooks/client/get.jsx`.
2. On load/run failure, keep **last-good** hook snapshot if any.
3. Else navigate/load **static** [`web/index.html`](../web/index.html) (WM + tiles).
4. Show non-blocking error toast/banner with path + message.
5. Profile C park (Vercel) always ships the static shell; live hook is for local tip/gateway.

Host glue: [`web/assets/clevos-fallback.js`](../web/assets/clevos-fallback.js) + `window.clevosShell.reportHookFailure`.

## Live reload

1. Edit CS under overlay (or tip with confirm).
2. Detect: inotify/desktop watch, or local tip server ETag poll / SSE.
3. Drop changed modules + importers from the module map; re-fetch; re-run `get.jsx`.
4. On error → last-good or static fallback.
5. Debounce ~100ms; status chip “Live” when watch active.

Browser MVP: [`web/assets/clevos-live-reload.js`](../web/assets/clevos-live-reload.js) (polls watched tip paths when `?live=1` or local host).

Desktop tip-host (in-window, no restart): `relay-client-desktop --repo <tip-git-repo> --live` (or `CLEVOS_LIVE=1`; [`scripts/clevos-desktop-watch.sh`](../scripts/clevos-desktop-watch.sh) defaults to it). A watcher thread polls `hooks/` (+ `CLEVOS_SHELL_OVERLAY`) every 400 ms, debounces 120 ms, rebuilds hook + `theme.yaml` + import closure **from the working tree** (the embedded gateway serves committed HEAD only), and posts it to the winit loop as a `TipBundle`. The window swaps the module map and re-runs the hook with fresh state; if the new tip fails, it restores and re-runs the last-good bundle. Verified on Xvfb: entry edit, module-only edit, and a syntax error (→ last-good) all applied in the same PID.

Desktop cold start renders the stock tip (2026-12-05; regression test `relay-runtime-desktop/tests/clevos_home.rs`):

![clevos-home on the desktop tip-host](img/clevos-home-desktop.png)

- **Tip written in the CleverScript subset:** arrow callbacks (no `function () {}` expressions), no `new` / `throw`, `.map` instead of `.push`, synchronous `fetch` → `{ ok, status, text }`, and a `field(obj, key)` helper because a missing key throws. `StyleContext` gets `src="hooks/client/theme.yaml"` (shipped with the tip).
- **Desktop host** resolves `@clevertree/style`, relay modules, and `@clevertree/video` like the gateway runner does.
- **Painter:** glyphs were all drawn at the window origin (ab_glyph `draw` coordinates are relative to the glyph bounds) and non-black text was dropped (pixels were not premultiplied). Text now blends in place, inherits `color` / `fontSize` from its parent, is measured with the real font, and the root background fills the window. Array children (`fragment`) are spliced into their parent; text-only elements flow as wrapping rows; `flexWrap` and `rgb()/rgba()` are parsed.
- **Still missing:** `<img>` painting (tile and dock icons), font weight, borders and radius, and arbitrary Tailwind values (`text-[10px]`). The JSX lexer splits text into word tokens and loses the original spacing (`client - hook`).

## Hybrid chrome

Status / dock / wallpaper / menu chrome = **CleverScript**. Finder lists, Notepad, video = **native** (see NATIVE_COMPONENTS). Finder search / FS index roadmap: [`FINDER.md`](FINDER.md) · [`FINDER_SEARCH.md`](FINDER_SEARCH.md). WM keyboard templates (Windows / Ubuntu-like): [`KEYBOARD.md`](KEYBOARD.md).
