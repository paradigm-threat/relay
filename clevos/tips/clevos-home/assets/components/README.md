# ClevOS Web Components

Organized component assets synced by `scripts/sync-web.sh` into `web/assets/components/`.

| Component | Web path | Native crate / module | Schema |
|---|---|---|---|
| Music | `assets/components/music/` (`ct-music.js`, `music-library.js`, `music-channel.js`, `music-core.js`, `music-theme.css`, `icons/`, `app-icon/`, `wasm/`) | `clevertree-components/crates/ct-music-core`, `ct-music-wasm`, `ct-music-jni`, `android/music`, `apps/music-desktop` | `schemas/ct-music.schema.json` |
| Chat Room | `assets/clevertree-room/` (kept at legacy URL for external embeds) | `clevertree-components/crates/ct-chat-core`, `android/chat` | `schemas/ct-channel.schema.json` |
| Notepad | `assets/components/notepad/` (`clevos-notepad-element.js`, `wasm/` from `scripts/build-notepad-wasm.sh`); page `notepad/` | `clevertree-components/crates/ct-notepad-core` | — |
| Inbox | `assets/components/inbox/` (`clevos-inbox-element.js`, `clevos-inbox-widget.js`, `wasm/` from `native/clevos-inbox/build-wasm.sh`); page `inbox/` | `native/clevos-inbox` | — |

Compatibility shims remain at `/assets/clevertree-room/music-library.js` and inside `ct-builtins.js` so existing embeds keep working.

Old notepad / inbox URLs are one-line shims: `/assets/clevos-notepad-element.js`, `/assets/clevos-inbox-element.js` and
`/assets/clevos-inbox-widget.js` inject the script from `assets/components/`; `/assets/inbox-wasm/clevos_inbox.js` and
`/assets/notepad-wasm/ct_notepad_core.js` re-export the moved modules (which load their `_bg.wasm` from the new folder,
so the old `.wasm` URLs are gone). A shim's `load` event fires before the real element script runs: wait on
`customElements.whenDefined(...)` rather than `onload`.
