# SI twofold-cache fixtures

Offline regression cases for Cache A (topic curation), outbox ack, Cache B (OS plans),
non-OS → Unorganized, topic-switch approval, **Finder** / **File history**, computer topic
taxonomy (ids **0–13**), and daily curation rules.

Architecture: [`../../docs/SI_TWOFOLD_CACHE.md`](../../docs/SI_TWOFOLD_CACHE.md). Seed catalog: **24** routines.
Taxonomy source: [`../topics/computer_topics.json`](../topics/computer_topics.json).

Run gateway unit tests + offline runners:

```bash
cd ../../relay-gateway && cargo test --lib si_console_state
cargo test --lib taxonomy_
node run-tag-autotag.mjs
node run-topic-taxonomy.mjs
```

JSON cases here are the human-readable contract; Rust tests enforce assign/create/reassign behavior.
