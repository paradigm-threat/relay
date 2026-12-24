# ClevOS Web Components

Organized component assets synced by `scripts/sync-web.sh` into `web/assets/components/`.

| Component | Web path | Native crate / module | Schema |
|---|---|---|---|
| Music | `assets/components/music/` (`ct-music.js`, `music-library.js`, `music-channel.js`, `music-core.js`, `music-theme.css`, `icons/`, `app-icon/`, `wasm/`) | `clevertree-components/crates/ct-music-core`, `ct-music-wasm`, `ct-music-jni`, `android/music`, `apps/music-desktop` | `schemas/ct-music.schema.json` |
| Chat Room | `assets/clevertree-room/` (kept at legacy URL for external embeds) | `clevertree-components/crates/ct-chat-core`, `android/chat` | `schemas/ct-channel.schema.json` |
| Notepad | `assets/components/notepad/` (`clevos-notepad-element.js`, `wasm/` from `scripts/build-notepad-wasm.sh`); page `notepad/` | `clevertree-components/crates/ct-notepad-core` | — |
| Inbox | `assets/components/inbox/` (`clevos-inbox-element.js`, `inbox-client.mjs`, `inbox.css`); page `inbox/` | `clevertree-components/apps/inbox-tauri` packages the same assets | — |

Inbox is a standard ClevOS reader surface. Its Markdown contract shares Chat's
\`ClevertreeSiMarkdown\` engine with an email policy that disables Chat widgets.
HTML mail uses an isolated preview, with remote content blocked by default and
one saved opt-in for display resources from all senders on the device or browser profile. The scoped mail endpoint must provide the
HTML part before the HTML reader is available. The web and Mac Inbox use the
same reader component.

Compatibility shims remain at `/assets/clevertree-room/music-library.js` and inside `ct-builtins.js` so existing embeds keep working.

Old notepad / inbox URLs are one-line shims: `/assets/clevos-notepad-element.js`, `/assets/clevos-inbox-element.js` and
`/assets/clevos-inbox-widget.js` inject the script from `assets/components/`; `/assets/inbox-wasm/clevos_inbox.js` and
`/assets/notepad-wasm/ct_notepad_core.js` re-export the moved modules (which load their `_bg.wasm` from the new folder,
so the old `.wasm` URLs are gone). A shim's `load` event fires before the real element script runs: wait on
`customElements.whenDefined(...)` rather than `onload`.
