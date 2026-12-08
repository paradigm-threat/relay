# SI routine cache (edge pattern)

**Status:** **M0–M6** + Phase **16 C1** + **twofold console cache** (Cache A topic curation + Cache B OS routines; outbox / overlay / jobs).  
**Product language:** Always **SI** (system intelligence). Do not say “AI” in clevos / Relay product UI or user-facing docs. External products (e.g. Fastly **AI** Accelerator) may be cited by their real names when comparing designs.  
**Scope now:** Track **every** Console ask; **build and cache OS action plans only**. Non-OS → **Unorganized** / unresolved locally. Console will eventually cover everything.

**Related:** [`../VISION.md`](../VISION.md) · [`FLEET_MESH.md`](FLEET_MESH.md) · [`CHAT.md`](CHAT.md) · [`SI_OS_MCP.md`](SI_OS_MCP.md) · [`SI_ONBOARD_STOPGAP.md`](SI_ONBOARD_STOPGAP.md) · [`SI_OS_CURATION.md`](SI_OS_CURATION.md) · [`SI_CACHE_STORAGE.md`](SI_CACHE_STORAGE.md) · [`SI_TWOFOLD_CACHE.md`](SI_TWOFOLD_CACHE.md) · Phase **10** / **16** in [`../PHASES.md`](../PHASES.md) · gateway `src/inference_cache.rs` · `src/si_console_state.rs` · `relay-gateway/docs/CLEVOS_OS_MCP.md`

---

## Intent

Narrow context-based asks to the most commonly requested **routines** — starting with **basic OS routines** (everything an OS could reasonably be asked to do). **Cache all requests.** When someone asks in the console / Chat and the ask matches a **common cached OS routine**, answer **immediately**, even when variables differ (filenames, paths, device names, …) as long as the **scenario / routine template** matches.

Uncached questions go to **built-in backends** (no user configuration) — **after** v0. If the OS layer does not know, high-quality backends answer, then the result is **cached**. Asks that are not OS-level routines are still cached by the best available means in the **OS-level distribution repo** (distributes OS files + cached SI requests). Across Relay generally: when backends are used and a question is common, the cache appears in-repo / DB so later hits are immediate.

**Agent rule:** every OS action the onboard SI can take is an **MCP tool** the user can call too — see [`SI_OS_MCP.md`](SI_OS_MCP.md). Cache stores **plans that name MCP tools**, not a private side channel.

### Token asymmetry → cache plans, not megaprompts (**validated**)

Typical LLM traffic for “answer / solution” work is **input-heavy**: production chat/agent traces often show ~**3:1 to 50:1** input:output (Azure / Mooncake / BurstGPT summaries; RAG and tool loops skew higher). OS-routine SI is closer to **classification + compact tool plans** than to long-form drafting — so durable cache entries must be **`template_id` + slots + MCP plan/result**, never raw megaprompt transcripts or console chrome.

| Do cache | Do not treat as the HIT payload |
|----------|----------------------------------|
| Normalized routine template + typed slots | Full multi-turn chat / system / tool-schema dumps |
| Compact MCP plans + short outcomes | Backend request bodies “for reproducibility” |
| Curated seed JSON in distro | Unredacted user traffic promoted wholesale |

**Massive-cache scenarios** (agent tool-loop replay, pasted logs, chat chrome, embedding corpora) are identified and **simplified** before put/promote — strip chrome, key by template, separate human conversational context from routine execution records. Storage tiers (git references vs tip-local / LAN / IPFS) and preprocessor toolchain: [`SI_CACHE_STORAGE.md`](SI_CACHE_STORAGE.md).

**Scope:** proper end result for OS routines is **manage this OS** via MCP — not “answer any question on earth.”

### Console input + concurrency (locked)

Canonical product wording: [`CHAT.md`](CHAT.md) **Console model**.

1. **Dual input:** the console accepts **command-line style** and **plain spoken natural language**. **SI** classifies which / how (`si_classify` → routine cache / backends). Users do not pick a mode. Product language: **SI**, not “AI.”
2. **Non-blocking:** the console is **not** a wait-for-reply REPL. Users keep sending while prior work runs; **SI** queues, schedules, and sorts concurrent jobs. Classify/lookup/execution must not freeze the input surface.

---

## Fastly parallel (external citation)

[Fastly AI Accelerator](https://docs.fastly.com/products/ai-accelerator) is an **edge semantic cache** in front of LLM APIs:

| Fastly mechanism | Behavior |
|------------------|----------|
| Pass-through edge | App talks to Fastly’s edge endpoint; provider is origin on miss |
| Semantic similarity | Embeds the prompt; cosine / threshold match reuses a prior response (default threshold **0.75** via `x-semantic-threshold`) |
| Segment key | Optional `x-semantic-cache-key` isolates tenants / scopes |
| TTL | `Cache-Control: max-age` (capped, e.g. 30 days) |
| Observability | Response header `x-semantic-cache: HIT` \| `MISS` |

Same product shape we want: **edge hit → immediate answer; miss → backend → store → next ask is a hit.** Difference: Fastly keys primarily on **prompt meaning**. clevos / Relay keys primarily on **routine template + variable slots** (deterministic OS scenarios), with optional semantic assist for free-form phrasing (**proposed** — deferred past v0 for OS path).

---

## Design: routine template key + variable slots

```
User ask  →  si_classify (MCP)  →  Routine template id + slots
                                      │
                         ┌────────────┴────────────┐
                         │ si_cache_lookup (MCP)    │
                         │ local → LAN → distro     │
                         └────────────┬────────────┘
                              HIT │         │ MISS
                                  ▼         ▼
                           Instant plan    Seed / OS-local knowledge
                           (MCP tool steps)   (v0) → later backends
                                                │
                                                ▼
                                         si_cache_put (+ distribute)
```

### Template key (**proposed**)

Canonical id for a scenario, independent of wording and of slot values:

| Example ask | Template id (**proposed**) | Slots |
|-------------|----------------------------|-------|
| “Delete `~/Downloads/old.zip`” | `os.fs.delete` | `path` |
| “Move that file to Desktop” | `os.fs.move` | `src`, `dst` |
| “What’s using port 8080?” | `os.net.port_owner` | `port` |
| “Install Firefox” | `os.pkg.install` | `package` |
| “Shut down” | `os.sys.shutdown` | — |
| “Go into receiver mode” | `os.mesh.receiver_enter` | — |
| “Explain this error log” (not an OS routine) | *(non-OS)* → general SI cache in distro repo | free-form / semantic |

**Hit rule:** same `template_id` (and compatible schema version) → **HIT**, then **rebind** slot values into a cached response / MCP tool plan. Do **not** require exact prompt text.

**Proposed vs Fastly:** Fastly ≈ soft semantic match on full prompt. Relay OS path ≈ **exact template id** + slot fill-in (safer for destructive OS actions). Free-form / non-OS may still use semantic similarity (**proposed** secondary path; not required for v0 OS demo).

### Variable slots

- Typed slots: `path`, `glob`, `port`, `package`, `service`, `device`, `ssid`, …
- Responses and tool plans stored as **templates** with placeholders (`{{package}}`), rendered on hit.
- Safety: high-risk templates (`os.fs.delete`, `os.sys.reboot`, `os.sys.shutdown`, `os.pkg.*`) **always** require confirm even on cache HIT (**proposed** default — locked for plan).

---

## Demo catalog (v0 — keep small)

Demo-sized list for “manage my OS.” Each row is a seed cache entry: template → MCP plan ([`SI_OS_MCP.md`](SI_OS_MCP.md)).

| # | Example asks | `template_id` | Slots | MCP tools | Confirm |
|---|--------------|---------------|-------|-----------|---------|
| 1 | “Install Firefox” / “Install VLC” | `os.pkg.install` | `package` | `os_pkg_install` | Yes |
| 2 | “Update the system” / “Update Firefox” | `os.pkg.update` | `package?` | `os_pkg_update` | Yes |
| 3 | “Remove VLC” | `os.pkg.remove` | `package` | `os_pkg_remove` | Yes |
| 4 | “What apps do I have?” | `os.apps.list` | `query?` | `os_apps_list` | No |
| 5 | “Shut down” / “Power off” | `os.sys.shutdown` | — | `os_sys_shutdown` | Yes |
| 6 | “Restart” / “Reboot” | `os.sys.restart` | — | `os_sys_restart` | Yes |
| 7 | “Open Settings” / “Open Wi‑Fi settings” | `os.settings.open` | `panel?` | `os_settings_open` | Mild |
| 8 | “Disk space?” / “System status” | `os.sys.status` | — | `os_sys_status` | No |
| 9 | “List Wi‑Fi networks” | `os.net.wifi_list` | — | `os_wifi_list` | No |
| 10 | “Connect to Wi‑Fi HomeNet” | `os.net.wifi_connect` | `ssid` | `os_wifi_connect` | Yes |
| 11 | “Network status” | `os.net.status` | — | `os_net_status` | No |
| 12 | “Go into receiver mode” | `os.mesh.receiver_enter` | — | `os_receiver_enter` | Mild |
| 13 | “Leave receiver mode” | `os.mesh.receiver_leave` | — | `os_receiver_leave` | No |
| 14 | “Are we on the mesh?” / “Fleet status” | `os.mesh.status` | — | `os_mesh_status` | No |

**Extended via M6 backends (not in distro seed):** fs delete/move, port owner — classify → miss → builtin planner → put → HIT. Still later: full semantic non-OS Q&A, auto distro promotion of user asks.

### Git routine seed catalog (Phase 16 / C1 — **seeded**)

Basic **git** ops and SI auto-curation must resolve from **local / LAN / distro cache** without an external server by default. Each row is a seed template → MCP plan ([`SI_OS_MCP.md`](SI_OS_MCP.md) · curation policy [`SI_OS_CURATION.md`](SI_OS_CURATION.md)).

| # | Example asks | `template_id` | Slots | MCP tools | Confirm |
|---|--------------|---------------|-------|-----------|---------|
| G1 | “Git status” / “What’s dirty?” | `os.git.status` | `path?` | `os_git_status` | No |
| G2 | “Stage these files” / “Git add README” | `os.git.add` | `paths` | `os_git_add` | Mild |
| G3 | “Commit” / “Save a checkpoint” | `os.git.commit` | `message?`, `path?` | `os_git_status` → `os_git_add`? → `os_git_commit` | Mild (trusted curation may skip) |
| G4 | “Show log” / “Recent commits” | `os.git.log` | `limit?`, `path?` | `os_git_log` | No |
| G5 | “Diff” / “What changed?” | `os.git.diff` | `path?`, `staged?` | `os_git_diff` | No |
| G6 | “Stash my changes” / “Pop stash” | `os.git.stash` | `action` (`push`\|`pop`\|`list`) | `os_git_stash` | Mild for push/pop |
| G7 | “List branches” / “Switch to main” / “New branch topic” | `os.git.branch` | `action`, `name?` | `os_git_branch_list` / create / checkout | Mild for create/checkout |

**Auto-curate (no user ask):** **daily** schedule (default) + optional idle debounce; topic batch uses the same `os.git.*` / `os.curation.*` plans under user rules ([`SI_OS_CURATION.md`](SI_OS_CURATION.md)). HIT path stays offline once seed + local puts are warm. Binaries never enter the commit blob; SI stages IPFS pointers only ([`IPFS.md`](IPFS.md)).

### Finder + file-history seed (Console topics — **seeded**)

| # | Example asks | `template_id` | Slots | MCP tools | Confirm | Console topic |
|---|--------------|---------------|-------|-----------|---------|---------------|
| F1 | “Find files named budget” / “Search for notes” | `os.fs.find` | `query` | `os_fs_find` | No | **Finder** (`finder`, id 7) |
| C1 | “Show file history rules” / “Commit schedule” | `os.curation.status` | — | `si_curation_get_rules` | No | **File history** (`file-history`, id 8) |
| C2 | “Run curation” / “Save file history” / “Daily commit now” | `os.curation.run` | `message?` | `os_git_status` → `si_curation_run_once` | Yes | **File history** |

**Seed file:** [`../si-cache/si_routine_seed.json`](../si-cache/si_routine_seed.json) — **24** routines total (14 demo + 7 git + Finder + 2 curation). Gateway embed + tip/`web/si-cache` stay in sync. Twofold Console flow (outbox → Cache A topics → Cache B plans): [`SI_TWOFOLD_CACHE.md`](SI_TWOFOLD_CACHE.md). Unorganized topic id **6** tracks non-OS asks without Cache B puts.

---

## Build plan (simple milestones)

| Milestone | Deliverable | Done when |
|-----------|-------------|-----------|
| **M0 — Docs** | Architecture + MCP catalog + demo list + proposed defaults | Docs merged; Profile D HOME untouched |
| **M1 — Seed cache + MCP surface** | Local JSON seed of demo templates; `/api/mcp/clevos-os` tools for classify/lookup/put + read-only OS stubs + confirm-gated destructive stubs | `si_cache_lookup` HIT on seed; user and agent call same tools |
| **M2 — Destructive execute + confirm** | Shutdown / restart / pkg install **execute** only with `confirm: true` (simulated unless `RELAY_OS_MCP_REAL_EXEC=1`) | HIT never silent-executes destructive tools — **done** in gateway |
| **M3 — Console / Chat prefer cache** | Profile C Chat local SI console (`clevos-si-console.js`): classify → lookup before backends; HIT chip; confirm before destructive execute | Repeated ask with different slots still HIT — **local console done**; Settings SI chips wired; Clevertree mesh-history prefer via `si_mesh_history` + `clevos-chat-prefer.js` |
| **M4 — LAN + backends** | Gateway durable store + `/api/si-cache/*` peer HTTP; lookup `local→lan→distro`; fleet put propagates; IRC `SI_CACHE WARM`/`INVALIDATE` | Peer B HITs after A’s put — **done** (backends on miss still deferred) |
| **M5 — Distro seed promotion** | Curated demo catalog in OS distribution repo (privacy-redacted) | Fresh install cold-starts with demo HITs offline — **done** (`si-cache/si_routine_seed.json` + tip/payload; gateway `RELAY_SI_SEED_PATH`) |
| **M6 — Backends on miss** | Built-in local OS planner (+ optional `RELAY_SI_BACKEND_URL`); auto `si_cache_put` (privacy=local); HIT `source: backend` | Miss on extended OS template → HIT + next ask local HIT — **done** |
| **C0–C5 — SI OS curation** | Git routine seed + curation rules + auto-commit worker + IPFS blob policy + offline hit-rate | See [`SI_OS_CURATION.md`](SI_OS_CURATION.md) · Phase **16** — **C0+C1 done**; **C2 MCP** (`si_curation_*`, daily default) landed — Settings UI + C3 real FS worker still open |
| **Twofold console** | Cache A topic curation + overlay/outbox/jobs; Cache B OS plans; live SI panel Approve | [`SI_TWOFOLD_CACHE.md`](SI_TWOFOLD_CACHE.md) — **landed** (unit fixtures green) |

**v0 efficiency rule:** ship **M1–M2** before backends or mesh cache. Seed file + MCP is enough to demo “manage my OS.”  
**Curation rule:** ship **git seed (C1)** before relying on external LLM backends for day-to-day history — offline / local / LAN is the default path.

---

## Edge hit path (console / Chat)

1. Console or Clevertree Chat (Profile C) receives an SI ask — **CLI-style or natural language** (same surface; SI classifies).
2. `si_classify` maps to `template_id` + slots (or “non-OS / general”). Input stays open; this step does **not** block further messages.
3. Lookup order (**proposed**):
   1. **Process / tip-local** hot cache  
   2. **LAN fleet** SI cache (`relay-gateway` mesh service — Phase 10)  
   3. **OS distribution repo** bundled / synced cache (git + optional IPFS)  
4. On HIT: return immediately (MCP tool plan); surface a truthful status chip when Settings / UX supports it (`SI cache: local` / `LAN` / `distro` — never fake inference). Concurrent asks may be in flight as separate jobs.
5. Profile **C** stays lean: no mandatory mesh daemon; web can still consume **distro-bundled** cache and remote Chat backends.

## Miss path

1. Try **OS-local knowledge** / **seed catalog** (routines the appliance already implements via MCP).
2. Else call **built-in backends** — default **local OS planner** (no network / no user API keys); optional Clevertree/fleet `RELAY_SI_BACKEND_URL` (+ ops token). Opt out: `RELAY_SI_BACKEND=0`.
3. On success: auto `si_cache_put` (privacy=local; templatized MCP plan) and return HIT `source: backend`.
4. Promote common entries into the **OS distribution repo** and/or LAN peers so the next machine (or reboot) hits cold-start less often (**M5**; curated only at first).

---

## Where cache lives

| Layer | Role |
|-------|------|
| **Gateway SI cache** | Durable disk + LAN peer HTTP (`RELAY_INFERENCE_CACHE` / `RELAY_SI_CACHE` / `RELAY_SI_CACHE_PEERS`) — **plans**, not transcripts |
| **OS MCP** | Sole execution / classify / lookup API — [`SI_OS_MCP.md`](SI_OS_MCP.md) |
| **OS distribution repo** | Lean: curated demo SI **seed** + indexes / CID **pointers** — [`../si-cache/`](../si-cache/) (M5; privacy-redacted). Bulky blobs → tip-local / IPFS ([`SI_CACHE_STORAGE.md`](SI_CACHE_STORAGE.md)) |
| **Fleet IRC mesh** | Discovery, history continuity, `SI_CACHE WARM` / `INVALIDATE` ([`FLEET_MESH.md`](FLEET_MESH.md)) |
| **Chat / SI UI** | Consumer of routine lane; conversational chrome stays in session store — **not** git |

Broader Relay principle: **common backend answers become durable cache** (compact plans in repo and/or DB) so peers and future sessions answer immediately. Same pattern as Fastly’s edge HIT, applied to git-native distribution + fleet mesh—not only to a CDN POPs product. Full tier matrix + Profile C vs full-OS toolchain: [`SI_CACHE_STORAGE.md`](SI_CACHE_STORAGE.md).

---

## Privacy & safety (**proposed** defaults)

- Do **not** put secrets, home-directory listings, or personal file contents into **public** distro cache entries.
- Slot values that look like PII / absolute home paths are **redacted or local-only** before promotion to shared distro / public peers.
- LAN mesh cache is **fleet-scoped**; public Ergo / catalog promotion is opt-in and curated.
- Destructive routines: cache the **plan**, not silent auto-execute, unless the user already confirmed an equivalent action in-session.
- Settings **SI & Fleet**: mesh / cache status chips only when verified; never invent “SI processing” (**UX kit** / Profile D S38).

---

## Open product choices → proposed defaults (actionable)

Prior SI doc pass left these open. Until product overrides, **implement against the defaults**:

| # | Question | **Proposed default** (plan assumes this) | Blocks code? |
|---|----------|------------------------------------------|--------------|
| 1 | Promotion: LAN-only vs public distro | **LAN + local by default**; distro gets **curated seed only** (demo catalog), not auto user traffic | No |
| 2 | Confirm-on-HIT for destructive | **Always re-confirm** (`confirm: true`) | No — locked |
| 3 | Built-in backends set / no user API keys | **No user API keys** hard rule; **M6** local planner default-on; optional hosted URL is ops-only | No |
| 4 | Classifier owner | **`si_classify` MCP** on local gateway/appliance; Chat/console calls it for **CLI + NL** (not a private tip-only path); console stays **non-blocking** | No |
| 5 | OS matching | **Strict template ids only** for OS in v0; semantic fallback later for non-OS | No |
| 6 | Non-OS cache keying | Defer; when needed: **exact hash + optional semantic** | No for OS v0 |
| 7 | Offline Profile C seed | **Yes** — ship demo seed catalog without mesh | No |
| 8 | Observability chips | MCP responses include `source`; Settings chips when verified (**M3**) | No |
| 9 | TTL / invalidation | **Versioned `schema_version`** on templates first; IRC warm/invalidate in M4; no short TTL on OS seed | No |
| 10 | Env name | Keep **`RELAY_INFERENCE_CACHE`**; add alias **`RELAY_SI_CACHE`** | No |

Nothing above blocks starting **M1**. Revisit #3 and #1 only before **M4/M5**.

---

## Mapping to current architecture

| Piece | Exists today | Gap |
|-------|--------------|-----|
| Product focus “100% SI” | `VISION.md`, Phase 10 | Runtime store + MCP OS surface |
| IRC + LAN mesh | Local Ergo + gateway HELLO/RESYNC | Multi-machine / mDNS still open |
| `inference_cache` | **M6:** durable store + LAN HTTP + IRC warm + distro seed + **backends on miss** (builtin planner / optional hosted URL → put) | Hosted provider expansion |
| Per-repo Relay MCP | `POST /api/mcp/:repo` | Sibling **`/api/mcp/clevos-os`** shipped (M1) |
| Chat embed | Phase 8 → clevertree.chat | Local SI console prefers cache (**M3**); Clevertree mesh-history prefer (`clevos.si.prefer` + `si_mesh_history`) |
| Settings SI & Fleet | Verified MCP health chips | Wired when `/api/mcp/clevos-os?health=1` reachable |
| Distro / GitFS / IPFS | Phase 13 + **M5** SI seed | Curated [`../si-cache/si_routine_seed.json`](../si-cache/si_routine_seed.json) in tip/payload |

**M1 done:** seed catalog, `si_*` + stub `os_*` MCP tools, confirm gate, HIT/MISS response shape.  
**M5 done:** OS-repo seed + tip/`web/si-cache` + payload `/opt/clevos/si-cache`; gateway loads file on start (embed fallback); `privacy: distro` puts redact home paths / PII; empty persist still HITs seed.

---

## Cross-links (implementers)

- OS MCP tool catalog: [`SI_OS_MCP.md`](SI_OS_MCP.md)
- SI OS curation (git history + offline cache growth): [`SI_OS_CURATION.md`](SI_OS_CURATION.md)
- Cache storage tiers / token asymmetry / toolchain split: [`SI_CACHE_STORAGE.md`](SI_CACHE_STORAGE.md)
- Profile C console / Chat: [`CHAT.md`](CHAT.md), home `/chat/` · Settings IA: UX kit **SI & Fleet**
- Fleet: [`FLEET_MESH.md`](FLEET_MESH.md)
- Git / IPFS: [`GIT_DESKTOP.md`](GIT_DESKTOP.md) · [`IPFS.md`](IPFS.md)
- Gateway enablement: `scripts/enable-fleet-mesh.sh` → `RELAY_INFERENCE_CACHE=1`
- Do **not** flip Profile D `HOME=yes` as part of this work
