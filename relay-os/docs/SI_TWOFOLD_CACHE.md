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

| id | slug | Role |
|----|------|------|
| 0 | `general` | Default |
| 1 | `system-health` | Status / net / mesh |
| 2 | `files` | Open / move / organize |
| 3 | `packages` | Install / remove / update pkgs |
| 4 | `updates` | System / app updates |
| 5 | `power` | Shutdown / reboot |
| **6** | **`unorganized`** | Uncognized / non-OS backlog (tracked, not Cache-B’d) |
| **7** | **`finder`** | Search / find files (`os.fs.find`) |
| **8** | **`file-history`** | Git + daily curation (`os.git.*`, `os.curation.*`) |

Bot-created dynamic topics may allocate ids ≥ 100. Topic **reassign** is a plan requiring UI Authorize (`si_topic_reassign` + `confirm: true`).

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

Default rules: **`cadence: daily`** (local hour 02:00), reasoned commit messages, topic/branch batching, path allow **`~/.clevos/shell/**` only**. MCP + Settings UI: `si_curation_*`. **C3** host commits; **C3b** scheduler; **C4** skips raw binaries; **C5** hit-rate in `si_cache_stats`. Policy: [`SI_OS_CURATION.md`](SI_OS_CURATION.md) · smoke [`../scripts/si-curation-local-smoke.sh`](../scripts/si-curation-local-smoke.sh).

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
| `si-cache/fixtures/*` | Curation batch, non-OS Unorganized, OS HIT, topic switch, locale HE, Finder/file-history |
| `cargo test --lib si_console_state` | Outbox, Cache A HIT, overlay, jobs, curation daily, Finder/history topics |
| `node si-cache/fixtures/run-tag-autotag.mjs` | Compose + SI reply `[[t:N]]` |
| `relay-gateway/scripts/validate-clevos-os-mcp.mjs` | Live MCP smoke (seedCount **24** + twofold tools) |

## Data-creep rules (locked)

1. Never cache full chat logs as HIT payloads.
2. Ship **deltas since ack** only; redact before send.
3. Cache A = topic assignment plans; Cache B = OS ToolPlans only (this phase).
4. Non-OS: track locally, remote decline handle, **no** Stage B cache put.
5. Topic reassign and destructive OS steps require **UI approval**.
6. Unorganized / unresolved is the respectful holding lane — not a dump into remote training logs.
