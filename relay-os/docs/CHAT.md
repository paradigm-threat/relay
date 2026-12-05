# Chat / SI (Phase 8)

**Production SI chat:** [https://clevertree.chat/](https://clevertree.chat/)  
**clevos wrapper:** `/chat/` (home tile → WM window)  
**Fullscreen SI surface:** `/chat/?surface=chat` or home `/?surface=chat`

## Role

Chat is the primary **SI (AI)** surface for clevos. CleverScript does not reimplement the chat stack; the shell **embeds / launches** Clevertree Chat (iframe wrapper + external fallback).

**Product shape:** Chat lives **inside** the one APK / product named **clevos** (shell or standalone). It is not a second OS or a second store name. Optional store flavor or shortcut may open Chat-first; same tip host; launcher label stays **clevos**. See [`VISION.md`](../VISION.md) · [`PROFILE_D_ANDROID.md`](PROFILE_D_ANDROID.md) · UX prompt [`CLEVOS_UX_CHATGPT_PROMPT.md`](CLEVOS_UX_CHATGPT_PROMPT.md).

## Surfaces

| URL | Behavior |
|-----|----------|
| `/chat/` | Chat page; in Profile C WM opens as a window (`cv-embed` hides chrome when iframed) |
| `/chat/?surface=chat` | Fullscreen Chat (minimal clevos chrome; SI-first) |
| `/?surface=chat` | Home bootstraps into fullscreen Chat (deep link / kiosk SI mode) |

## Fleet IRC expectation

When Profile **gateway** / **os** enables the SI fleet mesh (Phase 10):

- Chat should prefer **local mesh channel history** and peers over cold cloud-only fetches.
- IRC remains the default Relay server bus ([`FLEET_MESH.md`](FLEET_MESH.md)).
- Until mesh is live on a host, Chat still works against production `clevertree.chat`.

## Native note

Heavy media inside Chat rooms (video) stays on **native** players per [`NATIVE_COMPONENTS.md`](NATIVE_COMPONENTS.md).
