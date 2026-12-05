# Chat / SI (Phase 8)

**Production SI chat:** [https://clevertree.chat/](https://clevertree.chat/)  
**clevos wrapper:** `/chat/` (home tile → WM window)

## Role

Chat is the primary **SI (AI)** surface for clevos. CleverScript does not reimplement the chat stack; the home tip **launches** Clevertree Chat (iframe wrapper + external fallback).

## Fleet IRC expectation

When Profile **gateway** / **os** enables the SI fleet mesh (Phase 10):

- Chat should prefer **local mesh channel history** and peers over cold cloud-only fetches.
- IRC remains the default Relay server bus ([`FLEET_MESH.md`](FLEET_MESH.md)).
- Until mesh is live on a host, Chat still works against production `clevertree.chat`.

## Native note

Heavy media inside Chat rooms (video) stays on **native** players per [`NATIVE_COMPONENTS.md`](NATIVE_COMPONENTS.md).
