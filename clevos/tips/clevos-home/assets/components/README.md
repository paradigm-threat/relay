# ClevOS Web Components

Organized component assets synced by `scripts/sync-web.sh` into `web/assets/components/`.

| Component | Web path | Native crate / module | Schema |
|---|---|---|---|
| Music | `assets/components/music/` (`ct-music.js`, `music-library.js`, `music-channel.js`, `music-core.js`, `music-theme.css`, `icons/`, `app-icon/`, `wasm/`) | `clevertree-components/crates/ct-music-core`, `ct-music-wasm`, `ct-music-jni`, `android/music`, `apps/music-desktop` | `schemas/ct-music.schema.json` |
| Chat Room | `assets/clevertree-room/` (kept at legacy URL for external embeds) | `clevertree-components/crates/ct-chat-core`, `android/chat` | `schemas/ct-channel.schema.json` |
| Notepad | `assets/components/notepad/` (reserved; tip at `tips/clevos-notepad/`) | `clevertree-components/crates/ct-notepad-core` | — |
| Inbox | `assets/components/inbox/` (reserved; tip at `tips/clevos-home/inbox/`) | `clevertree-components/crates/ct-mail-core` | — |

Compatibility shims remain at `/assets/clevertree-room/music-library.js` and inside `ct-builtins.js` so existing embeds keep working.
