# SI OS curation (git history + offline-first cache)

**Status:** **C0–C5 + Desktop widen** — MCP + Settings History curation UI + dual-root commits (`~/.clevos/shell` + `~/Desktop` / `$CLEVOS_DESKTOP`) + daily/idle scheduler + pointer-only binary policy + `si_cache_stats` hit-rate / offline-ready. Home-wide / Documents still deferred.  
**Product language:** Always **SI** (system intelligence), never “AI” in clevos / Relay product copy. External **LLM backends** may be cited as optional fallbacks only.  
**Scope:** Among other jobs, **SI curates the OS** — especially **when / how / how often** to save into the local filesystem as **git commits**, driven by **user rules**, frequency, topics, and allowlists. Goal: **meaningful topic/branch history** with reasoned commit messages — not a per-file archive.  
**Related:** [`SI_ROUTINE_CACHE.md`](SI_ROUTINE_CACHE.md) · [`SI_TWOFOLD_CACHE.md`](SI_TWOFOLD_CACHE.md) · [`SI_OS_MCP.md`](SI_OS_MCP.md) · [`SI_CACHE_STORAGE.md`](SI_CACHE_STORAGE.md) · [`CHAT.md`](CHAT.md) · [`GIT_DESKTOP.md`](GIT_DESKTOP.md) · [`IPFS.md`](IPFS.md) · [`FINDER.md`](FINDER.md) · Phase **16** in [`../PHASES.md`](../PHASES.md) · gateway `relay-gateway/docs/CLEVOS_OS_MCP.md` · runtime `si_console_state.rs`

---

## Intent

clevos treats the user desktop / shell overlay as **git-native** ([`GIT_DESKTOP.md`](GIT_DESKTOP.md)). SI is not only a chat surface — it **curates** that history:

1. Decide **when** and **how** to commit (cadence, batching, message shape).
2. Honor **user curation rules** — what may enter history; text vs binary policy.
3. Keep **binaries off git blobs** — store **IPFS** addresses / pointer metadata in git instead ([`IPFS.md`](IPFS.md); Finder surfaces pointers — [`FINDER.md`](FINDER.md)).
4. Grow a **strong local cache** of **git-related routines** + compact SI **plans** (not megaprompt transcripts) so basic git ops **and** hands-off auto-curation work **offline / local / LAN by default** — external backends become **optional**, not required once the cache is rich enough.
5. Keep **git lean**: repo stores seed / indexes / IPFS **pointers**; bulky analyzer packages and blobs live tip-local / LAN / IPFS ([`SI_CACHE_STORAGE.md`](SI_CACHE_STORAGE.md)). Auto-curation writes **routine execution records**, never chat chrome.

Aligns with existing edge pattern: classify → routine cache HIT → MCP plan → execute ([`SI_ROUTINE_CACHE.md`](SI_ROUTINE_CACHE.md) M1–M6). Console stays **non-blocking** ([`CHAT.md`](CHAT.md)). Token-asymmetry rationale (cache plans, not prompts): [`SI_CACHE_STORAGE.md`](SI_CACHE_STORAGE.md).

```
User rules + topics + cadence
            │
            ▼
   SI curation policy  ──►  auto-commit worker (MCP git tools)
            │                        │
            │                        ├─ text / allowlisted paths → git commit
            │                        └─ binaries → IPFS add + .ipfs.json pointer → commit pointer
            ▼
   git routine cache (seed → local → LAN → distro)
            │
     HIT (offline) ──► MCP plan (status / add / commit / …)
     MISS ──► local planner / optional external LLM backend → si_cache_put
```

---

## Policy model (**proposed**)

User-editable rules live under Settings → **SI & Fleet** / **History curation** (**C2b** landed). Defaults below match MCP `si_curation_*` + Settings.

### Commit cadence

| Mode | Behavior | Default |
|------|----------|---------|
| **Daily schedule** | Catch-up commit once per day (default product cadence) | **On** — local hour **02:00** (**locked** for Console file-history) |
| **Idle debounce** | After N seconds with no FS churn in watched trees | **Optional** — 120s when `daily_plus_idle` or `idle` |
| **Topic batch** | Group dirty paths by topic / path prefix into one commit | **On** |
| **Manual only** | SI never auto-commits; user / console asks | Off (user can switch) |
| **Interval floor** | Never more often than every T minutes even if busy | **On** — 5 min floor when idle mode is on |
| **Quiet hours** | Suppress auto-commit in a wall-clock window | Off |

**Default cadence:** `daily` (meaningful reasoned commit messages + topic/branch batching). MCP: `si_curation_get_rules` / `si_curation_put_rules` / `si_curation_run_once`. Console topics: **Finder** (`finder`) and **File history** (`file-history`).

SI chooses **message style** from rules (short summary vs topic + file list). Destructive history rewrites (`reset --hard`, force push) are **never** auto; always confirm via MCP.

### Allowlists / denylists

| Rule | Meaning |
|------|---------|
| **Path allow** | Only these globs may become curation **git roots** — **default `~/.clevos/shell/**` + `~/Desktop/**`** (Desktop skipped until it is a git repo; Settings / `put_rules` can edit) |
| **Path deny** | Never stage (secrets, `target/`, `node_modules/`, `.env*`, credentials) — merge with [`templates/repo-rules/`](../templates/repo-rules/) |
| **Topic tags** | Optional labels that gate cadence (“docs”, “tips”, “media”) |
| **Max blob size (git)** | Above threshold → must use IPFS pointer path, not git blob |

### Text vs binary policy

| Kind | Git history | Network / content address |
|------|-------------|---------------------------|
| **Text** (source, markdown, JSON pointers, configs) | Full content in commits when allowlisted | Optional; local git is enough |
| **Binary** (media, WASM, images, archives) | **Pointer / metadata only** (`.ipfs.json` or equivalent) | **IPFS** CID; resolve via local Kubo / LAN / gateway ([`IPFS.md`](IPFS.md)) |
| **Secrets / credentials** | **Never** | Never |

Pre-commit hooks already reject raw binaries unless they are IPFS pointers ([`GIT_DESKTOP.md`](GIT_DESKTOP.md)). SI curation **must** follow the same rule — auto-commit of a binary blob is a policy failure.

### IPFS pointers for blobs

When SI (or the user) saves a binary into a curated tree:

1. `ipfs add` (local Kubo) → CID.
2. Write / update `.ipfs.json` pointer beside the logical path.
3. Stage **pointer only**; commit via git MCP tools.
4. Finder / GitFS show pointer + optional resolve badge ([`FINDER.md`](FINDER.md) · [`GIT_DESKTOP.md`](GIT_DESKTOP.md)).

Git history remains small and reviewable; content stays on the content-addressed network (local pin first).

---

## Offline-first cache growth

**Goal:** After the git routine seed + user/local puts are rich enough, asking for basic git ops **or** doing nothing while SI auto-curates does **not** require an external server by default.

| Layer | Role for curation |
|-------|-------------------|
| **Distro seed** | Ship `os.git.*` templates (status, add, commit, log, diff, stash, branch) — see catalog in [`SI_ROUTINE_CACHE.md`](SI_ROUTINE_CACHE.md); **compact plans only** |
| **Local durable cache** | Successful classify/**plan**/put from console or auto-worker — strip conversational chrome before put ([`SI_CACHE_STORAGE.md`](SI_CACHE_STORAGE.md)) |
| **LAN fleet** | Peer HIT for shared fleet machines ([`FLEET_MESH.md`](FLEET_MESH.md)) |
| **Local OS planner** + optional full-OS **preprocessor** libs | Miss path without network (M6); first-pass analyzers before hosted inference |
| **External LLM backends** | **Optional** fallback when local/LAN/distro miss and user/ops enable them — never the default once offline hit-rate targets are met |

**Routine vs chat:** curation workers and `os.git.*` HITs use the **routine execution** lane. Human console transcripts stay in Chat/session storage and must not enter git history or distro seed.

### Success metrics (**proposed**)

| Metric | Target (plan) |
|--------|----------------|
| Offline HIT rate for `os.git.*` seed asks | ≥ **95%** on cold appliance with seed only |
| Auto-curation cycle needing external backend | **0%** for allowlisted text commits + IPFS pointer commits |
| Default product path | **local / LAN**; hosted `RELAY_SI_BACKEND_URL` ops-only |

Measure via `si_cache_stats` + curation worker counters (Phase 16 C5). When targets hold, product copy and defaults treat external backends as **opt-in**, not ambient dependency.

---

## MCP surface (git curation)

All curation actions go through **OS MCP** — agent and user share one catalog ([`SI_OS_MCP.md`](SI_OS_MCP.md)). No private auto-commit socket.

| Area | Tools (**proposed** / stub) |
|------|-----------------------------|
| Read-only git | `os_git_status`, `os_git_log`, `os_git_diff`, `os_git_branch_list` |
| Mild mutate | `os_git_add`, `os_git_stash`, `os_git_branch_create` / `checkout` |
| Destructive / history | `os_git_commit` (mild–confirm), later reset/rebase **always confirm** |
| Policy | `si_curation_get_rules`, `si_curation_put_rules`, `si_curation_run_once` |
| Blobs | Reuse IPFS helpers / scripts; MCP may wrap `os_ipfs_add_pointer` (**proposed**) |

Confirm policy: commit of allowlisted text = mild (Settings “trusted curation” may skip); path-deny hits and any rewrite = **confirm**. Cache HIT never silent-executes destructive git.

---

## Phased plan

| Phase | Deliverable | Done when |
|-------|-------------|-----------|
| **C0 — Docs** | This doc + VISION/PHASES/cross-links + git seed catalog in SI_ROUTINE_CACHE / SI_OS_MCP | Docs merged |
| **C1 — Seed git routines** | Distro/seed JSON entries for `os.git.status|add|commit|log|diff|stash|branch`; MCP stubs; console HIT offline | Cold start HIT without network — **done** |
| **C2 — Curation rules** | `si_curation_*` MCP + Console **File history** + Settings **History curation** UI | **Done** (daily default; Settings persists via `put_rules`) |
| **C3 — Auto-commit worker** | Real commits + host `os_git_*`; C3b scheduler (daily / idle) | **Done** for shell overlay + Desktop (skip non-git Desktop) |
| **C4 — IPFS blob policy** | Worker skips raw binaries (`.ipfs.json` OK); tip pre-commit agrees; Finder `ipfs` badge | **Done** for allowlisted curation roots |
| **C5 — Offline hit-rate** | `si_cache_stats`: `hit_rate`, `distro_hits` / `local_hits` / `lan_hits` / `backend_hits`, `offline_ready`, curation counters | **Done** (target 0.95; Settings HIT-rate chip) |

**Non-goals this pass:** force-push automation, rewriting Phase 13 GitFS, flipping Profile D `HOME=yes`.

**Seed note:** [`../si-cache/si_routine_seed.json`](../si-cache/si_routine_seed.json) is **24** routines (14 demo + 7 `os.git.*` + `os.fs.find` + `os.curation.status|run`). Gateway embed + tip/`web/si-cache` stay in sync. Console topics **Finder** (id 7) and **File history** (id 8) are first-class; twofold ask→topic→plan path: [`SI_TWOFOLD_CACHE.md`](SI_TWOFOLD_CACHE.md).

---

## Cross-links (implementers)

- Routine cache + M0–M6 + **git seed catalog**: [`SI_ROUTINE_CACHE.md`](SI_ROUTINE_CACHE.md)
- Cache storage tiers / plans-not-prompts / toolchain: [`SI_CACHE_STORAGE.md`](SI_CACHE_STORAGE.md)
- OS MCP tools (incl. `os_git_*`): [`SI_OS_MCP.md`](SI_OS_MCP.md)
- Git desktop / GitFS / overlay auto-commit: [`GIT_DESKTOP.md`](GIT_DESKTOP.md)
- IPFS pointers: [`IPFS.md`](IPFS.md)
- Finder places / SI-aware FS: [`FINDER.md`](FINDER.md)
- Console dual input + non-blocking: [`CHAT.md`](CHAT.md)
- Phase checklist: [`../PHASES.md`](../PHASES.md) Phase **16**
- Gateway runtime pointer: `relay-gateway/docs/CLEVOS_OS_MCP.md`
