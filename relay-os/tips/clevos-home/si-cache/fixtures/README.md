# SI twofold-cache fixtures

Offline regression cases for Cache A (topic curation), outbox ack, Cache B (OS plans),
non-OS → Unorganized, topic-switch approval, **Finder** / **File history** topics, and daily curation rules.

Architecture: [`../../../../docs/SI_TWOFOLD_CACHE.md`](../../../../docs/SI_TWOFOLD_CACHE.md). Seed catalog: **24** routines. Canonical fixtures: [`../../../../si-cache/fixtures/`](../../../../si-cache/fixtures/).

Run gateway unit tests:

```bash
cd ../../../../relay-gateway && cargo test --lib si_console_state
```

JSON cases here are the human-readable contract; Rust tests enforce behavior.
