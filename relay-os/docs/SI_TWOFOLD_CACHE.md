# Twofold SI cache (topic curation + OS routines)

**Status:** Locked architecture + gateway runtime (`relay-gateway/src/si_console_state.rs` + MCP on `/api/mcp/clevos-os`). Unit fixtures green.  
**Product language:** **SI**, never “AI” in clevos UI copy.

Remote MCP agents **cannot** read local `#console` IRC. We therefore **never** cache chat logs as HIT payloads. Durable cache entries are always **scenario plans**.

**Related:** [`SI_ROUTINE_CACHE.md`](SI_ROUTINE_CACHE.md) · [`SI_OS_MCP.md`](SI_OS_MCP.md) · [`SI_OS_CURATION.md`](SI_OS_CURATION.md) · [`SI_CACHE_STORAGE.md`](SI_CACHE_STORAGE.md) · [`CHAT.md`](CHAT.md) · [`FINDER.md`](FINDER.md) · fixtures [`../si-cache/fixtures/`](../si-cache/fixtures/)

## Cache A — topic curation

| | |
|--|--|
| **Question** | Given these sanitized utterances, which topic(s) do they belong to / create? |
| **Cached object** | Assignment plan: `msg_ref[] → topic_id` (+ create-topic metadata) |
| **MCP** | `si_outbox_*`, `si_curate_topics`, `si_overlay_get` |
| **Apply** | Local **annotation overlay** (`msg_ref → topic_id`) — do **not** rewrite IRC PRIVMSG |

Batch rule: every `msg_ref` in a shipped delta gets an assignment in the **same** plan (M1 creates topic T and M2 maps to T together).

### Console topic index (static families)

Canonical JSON: [`../si-cache/topics/computer_topics.json`](../si-cache/topics/computer_topics.json). Topics organize **Cache A + jobs** (and Console `[[t:N]]` slices) — they are **not** a second Cache B keyspace.

| id | slug | Role |
|----|------|------|
| 0 | `general` | OS fallback that doesn’t fit a sharper family |
| 1 | `system-health` | Status, mesh status, open Settings |
| 2 | `files` | Move / delete (mutate; not search) |
| 3 | `packages` | Install / remove pkgs |
| 4 | `updates` | Package / system updates |
| 5 | `power` | Shutdown / reboot |
| **6** | **`unorganized`** | Non-OS / unrecognized backlog (tracked, not Cache-B’d) |
| **7** | **`finder`** | Search / find files (`os.fs.find`) |
| **8** | **`file-history`** | Git + daily curation (`os.git.*`, `os.curation.*`) |
| **9** | **`network`** | Wi‑Fi, net status, port owner |
| **10** | **`apps`** | App list / receiver mode |
| **11** | **`devices`** | Host-bridge / Device apps / peripherals |
| **12** | **`storage`** | Disk space / mount / USB |
| **13** | **`security`** | Firewall / access / credentials asks |

Keep this list **small**. Everyday computer asks must HIT a static family. Bot-created dynamic topics may allocate ids ≥ 100 for rare/custom creates only. Topic **reassign** requires UI Authorize (`si_topic_reassign` + `confirm: true`).

## Cache B — OS routine plans

| | |
|--|--|
| **Question** | Given one curated topic’s ask + OS variables, what MCP plan runs? |
| **Cached object** | `template_id` + slots + ToolPlan (`si_cache_lookup` / seed / put) |
| **MCP** | `si_job_plan`, `si_cache_lookup`, `si_job_approve` / `si_job_cancel` |
| **Seed** | **24** routines in [`../si-cache/si_routine_seed.json`](../si-cache/si_routine_seed.json) |
| **Non-OS** | Remote **declines** handling; job stays **unresolved** under **Unorganized** — no Cache B put |

## Log shipping (outbox)

1. `si_outbox_append` queues lines with stable `msg_ref`.
2. `si_outbox_delta` returns **sanitized** lines since last ack (redact tokens / home paths).
3. `si_curate_topics` assigns topics (Cache A HIT/MISS); advances ack.
4. Until ack, the next delta **includes** prior unacked lines (at-least-once).

## Jobs + approval (UI replaces prompts)

States: `pending` | `planning` | `awaiting_approval` | `ready` | `running` | `done` | `failed` | `cancelled` | `unresolved`.

- Destructive OS steps and **topic reassign** require `confirm: true` via panel/chat **Approve** — not chat “yes” alone.
- No interactive shell prompts to the user for OS routines.
- SI replies must include `[[t:N]]` for the job topic (`tagSiReply` / `topic_tag`).
- Live panel: `si_panel_snapshot` + Console `{{widget:si.jobs}}`.

## File-history curation (ties to Cache A/B)

Default rules: **`cadence: daily`** (local hour 02:00), reasoned commit messages, topic/branch batching, path allow **shell + Desktop**. MCP + Settings UI: `si_curation_*`. **C3** dual-root host commits; **C3b** scheduler; **C4** skips raw binaries; **C5** hit-rate in `si_cache_stats`. Policy: [`SI_OS_CURATION.md`](SI_OS_CURATION.md) · smoke [`../scripts/si-curation-local-smoke.sh`](../scripts/si-curation-local-smoke.sh).

## Licensing (Hugging Face) — apps vs Hub

- **Libraries** (`transformers`, `tokenizers`, `sentence-transformers`): **Apache-2.0** — OK to use/redistribute in a commercial app with license/NOTICE attribution. Hub ToS do **not** override OSS licenses.
- **Weights**: per **model card**. Prefer commercially explicit Apache-2.0 checkpoints (e.g. Snowflake Arctic Embed). Avoid MS MARCO gray-area MiniLM for shipped OS; skip gated Llama/Gemma-style licenses.
- **Hub Inference / downloads on the request path**: **forbidden** for clevos SI. Optional ONNX embedder on the **server** only, later, for classify assist — never Fastly-style soft HIT on destructive OS tools.

## Recognition funnel

Normalize → locale phrase tables (en + he seed verbs) → `si_classify` → Cache B lookup **or** Unorganized. Language-agnostic `template_id`s. Track everything; cache OS actions only this phase.

## Fastly parallel (citation only)

Fastly AI Accelerator = semantic prompt → prior **answer text**. clevos keys OS traffic on **routine templates + slots** (safer for agentic MCP). See [`SI_ROUTINE_CACHE.md`](SI_ROUTINE_CACHE.md).

## Fixtures / regressions

| Fixture / test | Covers |
|----------------|--------|
| `si-cache/topics/computer_topics.json` | Static taxonomy ids 0–13 |
| `si-cache/fixtures/topic_taxonomy.json` | Ask → topic slug matrix + batch same/different families |
| `si-cache/fixtures/*` | Curation batch, non-OS Unorganized, OS HIT, topic switch, locale HE, Finder/file-history |
| `cargo test --lib si_console_state` | Outbox, Cache A HIT, taxonomy assign/create/reassign, curation |
| `node si-cache/fixtures/run-tag-autotag.mjs` | Compose + SI reply `[[t:N]]` |
| `node si-cache/fixtures/run-topic-taxonomy.mjs` | Offline taxonomy JSON contract (ids/slugs/examples) |
| `relay-gateway/scripts/validate-clevos-os-mcp.mjs` | Live MCP smoke (seedCount **24** + twofold tools) |

## Data-creep rules (locked)

1. Never cache full chat logs as HIT payloads.
2. Ship **deltas since ack** only; redact before send.
3. Cache A = topic assignment plans; Cache B = OS ToolPlans only (this phase).
4. Non-OS: track locally, remote decline handle, **no** Stage B cache put.
5. Topic reassign and destructive OS steps require **UI approval**.
6. Unorganized / unresolved is the respectful holding lane — not a dump into remote training logs.
