# SI twofold-cache fixtures

Offline regression cases for Cache A (topic curation), outbox ack, Cache B (OS plans),
non-OS → Unorganized, topic-switch approval, **Finder** / **File history** topics, and daily curation rules.

Architecture: [`../../docs/SI_TWOFOLD_CACHE.md`](../../docs/SI_TWOFOLD_CACHE.md). Seed catalog: **24** routines.

Run gateway unit tests:

```bash
cd ../../relay-gateway && cargo test --lib si_console_state
node run-tag-autotag.mjs
```

JSON cases here are the human-readable contract; Rust tests enforce behavior.
