# Shell hook (clevos default client route)

**Status:** Phase 12  
**Related:** [`GIT_DESKTOP.md`](GIT_DESKTOP.md) · [`IPFS.md`](IPFS.md) · [`NATIVE_COMPONENTS.md`](NATIVE_COMPONENTS.md)

## Default route

clevos is the **default Relay client hook** for the fullscreen OS surface:

`RELAY_PUBLIC_PRESET_REMOTE_HOOK` → `{base}/hooks/client/get.jsx`

Same mechanism as [relay-client-web](../../relay-client-web/README.md). The tip that owns this route is **`tips/clevos-home`** (product name **clevos-shell**; path kept for deploy continuity).

| Host | Behavior |
|------|----------|
| Profile C / static `web/` | [`web/index.html`](../web/index.html) is the **static fallback shell**; hook tip is the preferred live route when a tip host is present |
| Desktop / tip-host | Loads `hooks/client/get.jsx` fullscreen |
| Hook fail | Host shows static shell + optional “Recovered shell” banner ([fallback contract](#fallback-contract)) |

## Tip layout

```
tips/clevos-home/           # aka clevos-shell
  hooks/client/get.jsx      # default OS route
  apps.json
  hooks/client/chrome/      # status, dock, wallpaper — CS modules
  apps/                     # app descriptors / launch contracts
  assets/                   # IPFS pointer stubs only (CIDs)
  fallback/                 # notes / mirrors for static recovery
  .gitignore                # repo rules — no binaries
  index.html                # static fallback mirror source for web/
```

## Overlay merge

| Layer | Path | Role |
|-------|------|------|
| System | tip repo (`tips/clevos-home`) | Product shell; replaceable by update |
| User | `~/.clevos/shell/` (**git repo**) | Overlay; user wins style/layout; system wins `required` safety keys |

Init overlay: [`scripts/ensure-shell-overlay.sh`](../scripts/ensure-shell-overlay.sh).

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

Known gap: the stock `tips/clevos-home/hooks/client/get.jsx` uses `function () {}` expressions that the desktop CleverScript parser rejects, and the desktop painter currently shows no text even for simple hooks (cold start too) — renderer work, independent of reload.

## Hybrid chrome

Status / dock / wallpaper / menu chrome = **CleverScript**. Finder lists, Notepad, video = **native** (see NATIVE_COMPONENTS).
