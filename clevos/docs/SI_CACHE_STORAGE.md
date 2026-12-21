# SI cache storage (tiers, prompt vs plan, toolchain)

**Status:** Architecture plan — aligns with Phase **10** (routine cache) + Phase **16** (curation) + **twofold Console** (Cache A topics / Cache B OS plans) + Profile C lean vs Profile A full OS.  
**Product language:** Always **SI** (system intelligence). Never “AI” in clevos / Relay product UI. External LLM / CDN products may be cited by real names when comparing designs.  
**Related:** [`SI_ROUTINE_CACHE.md`](SI_ROUTINE_CACHE.md) · [`SI_TWOFOLD_CACHE.md`](SI_TWOFOLD_CACHE.md) · [`SI_OS_CURATION.md`](SI_OS_CURATION.md) · [`SI_OS_MCP.md`](SI_OS_MCP.md) · [`CHAT.md`](CHAT.md) · [`IPFS.md`](IPFS.md) · [`GIT_DESKTOP.md`](GIT_DESKTOP.md) · [`LEAN_BUDGETS.md`](LEAN_BUDGETS.md) · [`../VISION.md`](../VISION.md) · [`../PHASES.md`](../PHASES.md)

---

## Verdict: token asymmetry → cache plans, not megaprompts

**Claim:** For typical “answer / solution” traffic, **LLM input (prompt) tokens ≫ output tokens**. For **OS-routine SI**, caching raw prompt transcripts is wasteful; cache **normalized routine templates + slots + compact MCP plans / results** instead.

### Evidence (external)

| Signal | What it shows | Source |
|--------|---------------|--------|
| Production traces | Chat / agent / tool workloads are strongly input-heavy: Azure conversation ~**15:1** input:output; Kimi conversation ~**35:1**; Kimi tool/agent ~**47:1**; BurstGPT chat ~**3–3.5:1**. Code-assist traces can exceed **100:1**. | [Inference in production — workload types](https://hiren.me/posts/inference-in-production-part-5/) (derived from Azure / Mooncake / BurstGPT traces) |
| Enterprise ratios | Knowledge Q&A / RAG often **5:1–20:1**; chat support **3:1–8:1**; classification / routing **10:1–50:1**. Drafting / long reasoning are the exceptions (output can dominate). | [AI Input vs Output Tokens](https://www.askbobai.com/blog/ai-input-vs-output-tokens) |
| Context growth | Median gateway traffic reported ~**19 input tokens per 1 output**; heavy tail prompts exceed **100k+** input (tool schemas, history, RAG, agent replay). | [Requesty — context window ratio](https://www.requesty.ai/blog/context-window-new-battleground-input-output-ratio) |
| Industry products | Prompt caching (e.g. Anthropic) exists to reuse large stable **prefixes** (tools + system + history), not to store “the answer” as a megascript. | [Anthropic prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching) |

**OS-routine SI is closer to classification / tool-plan than to essay drafting:** a short user ask (“Install Firefox”) rides on a large classifier / tool-schema / chrome prefix; the durable value is a **small templatized MCP plan** (`os.pkg.install` + `{{package}}`), not the megaprompt that produced it.

**Implication (locked for plan):**

| Cache this | Do not cache as the primary durable unit |
|------------|------------------------------------------|
| `template_id` + schema version | Full chat transcripts / console chrome |
| Typed **slots** (path, package, …) | Raw absolute PII paths in **public** tiers |
| Compact **MCP tool plans** + short result summaries | Full backend request/response JSON bodies |
| Optional embedding of the **normalized ask** (for classify assist) | Unstripped multi-turn human conversation |

Fastly-style semantic prompt cache remains a useful **external citation** for edge HIT/MISS UX; clevos keys OS traffic on **routine templates**, which is the correct simplification when input asymmetry is this large. Details: [`SI_ROUTINE_CACHE.md`](SI_ROUTINE_CACHE.md).

---

## Scope discipline — proper end result for OS routines

OS-routine SI’s job is **not** “answer any question on earth.”

| In scope | Out of scope (v0 / routine path) |
|----------|----------------------------------|
| Manage **this** OS: pkgs, net, power, apps, mesh, git curation, FS helpers | Open-world encyclopedia / homework / creative writing |
| Deterministic **MCP plans** the user can also call ([`SI_OS_MCP.md`](SI_OS_MCP.md)) | Private agent side-channels |
| Offline / local / LAN HIT for common scenarios | Mandatory cloud LLM for seed routines |
| Compact execution records | Storing megaprompt chats as “the cache” |

Non-OS asks may still use general SI surfaces and optional backends; they must **not** bloat the OS routine seed or force git to hold chat dumps. See **routine vs chat** below.

---

## Storage tiers — keep git lean

**Music:** the catalog keeps sha256 and CID references and players fetch the bytes from LAN peers or IPFS, verified by hash. See [`IPFS.md`](IPFS.md#music-sync).

**Principle:** The **OS distribution / desktop git repo holds references** (indexes, template ids, CIDs, small JSON seeds). **Bulky blobs** live in tip-local stores, LAN peers, or IPFS — same spirit as binary-via-IPFS ([`IPFS.md`](IPFS.md) · [`SI_OS_CURATION.md`](SI_OS_CURATION.md)).

```
┌─────────────────────────────────────────────────────────────┐
│  Git / distro repo (lean)                                   │
│  • si_routine_seed.json (curated templates + compact plans) │
│  • indexes / schema_version / CID pointers                  │
│  • privacy-redacted promotion candidates (curated only)     │
└───────────────┬─────────────────────────────┬───────────────┘
                │                             │
                ▼                             ▼
┌───────────────────────────┐   ┌─────────────────────────────┐
│  Tip-local / gateway disk │   │  Content-addressed / mesh   │
│  • durable SI store       │   │  • IPFS pins (large blobs)  │
│  • process hot cache      │   │  • LAN peer HTTP SI cache   │
│  • chat session chrome    │   │  • fleet IRC WARM/INVALIDATE│
│    (not in git)           │   │                             │
└───────────────────────────┘   └─────────────────────────────┘
```

### What is git-tracked vs elsewhere

| Artifact | Git / distro | Tip-local / gateway | LAN | IPFS |
|----------|--------------|---------------------|-----|------|
| Curated **seed** templates + MCP plans (`si-cache/`) | **Yes** (small JSON) | Mirror / embed | Optional sync | No (unless packaging a release bundle as CID) |
| Local `si_cache_put` after miss | No (until curated promotion) | **Yes** | Propagate on put | Optional for oversized attachments |
| Indexes / `template_id` catalogs / stats summaries | Yes (summaries) | Yes (full) | Yes | Rare |
| Chat / console **transcripts** | **Never** | Session / local DB only | Fleet history via IRC retain — not git | No |
| Embeddings / model weights / large analyzers | **Pointers only** if referenced | Optional local cache | Optional | **Preferred** for bulky packages |
| Binary media / WASM / images | **`.ipfs.json` pointer only** | Resolve locally | Swarm | **CID body** |

**Git stays lean:** seed JSON and pointers are reviewable text. Gateway durable store (`RELAY_INFERENCE_CACHE` / `RELAY_SI_CACHE`) and Kubo pins absorb volume.

---

## Prompt vs plan caching

| Mode | Key | Payload | When |
|------|-----|---------|------|
| **Plan cache (primary, OS)** | `template_id` + `schema_version` | Slots schema + MCP steps + short result template | All manage-my-OS routines |
| **Normalized ask assist** | Hash / light embedding of **stripped** ask | Points at `template_id` | Classify when phrasing varies |
| **Semantic prompt cache (secondary)** | Soft similarity on free-form text | Prior **answer text** or plan | Non-OS / general SI only; deferred past OS v0 |
| **Raw transcript store** | Session id | Full turns + chrome | Debug / user history UX — **not** the routine HIT path |

### Simplify “massive cache scenarios”

Identify and shrink before storing:

| Scenario | Why it gets huge | Simplify to |
|----------|------------------|---------------|
| Multi-turn chat chrome + system + tool schemas | Input asymmetry; every turn resends prefix | Strip to `template_id` + slots; drop chrome |
| Agent tool-loop replay | 10k–100k+ token contexts | Persist final **plan + outcome**, not the loop |
| RAG / “explain this whole log” pasted into OS path | Non-routine; dump-sized input | Classify **out of OS routine**; local-only attachment or IPFS CID; never seed |
| Distro promotion of user traffic | PII + megabytes of prompts | Curated seed only; redact; promote **plans** |
| Shipping model weights next to seed | Binary bloat in git | Full-OS toolchain package + IPFS; Profile C stays lean |

**Identification heuristics (implementers):**

1. Entry size ≫ compact plan size (e.g. > ~4 KiB of prompt text for a single OS routine) → strip or reject for shared tiers.  
2. Payload contains role markers / “system:” / tool JSON schemas → **chat chrome**; do not promote.  
3. Same `template_id` already HITs with different wording → do not store another prompt variant; store slot examples at most.  
4. Non-`os.*` template with large free-form body → general SI path; local privacy default.

---

## Routine execution records vs human conversational context

Keep two lanes hard-split:

| Lane | Owns | Storage | Feeds HIT? |
|------|------|---------|------------|
| **Routine execution** | `template_id`, slots, MCP plan, confirm outcome, short result | Seed + durable SI cache + LAN | **Yes** — primary |
| **Human conversational context** | Chat turns, clarifications, UX chrome, session tone | Chat / console session store; optional IRC history | **No** — may inform classify once, then discard for cache put |

Auto-curation (Phase 16) uses **routine** plans (`os.git.*`) under user rules — it must not write chat dumps into git. Console remains non-blocking ([`CHAT.md`](CHAT.md)); concurrent jobs attach to routine records by job id, not by pasting the whole transcript into the cache entry.

```
Console ask ──► outbox delta ──► Cache A (si_curate_topics / overlay)
                     │
                     ├──► OS ask ──► Cache B (si_classify → lookup / put plan)
                     ├──► Unorganized (id 6) — track, no Cache B put
                     └──► chat lane (session UX only; never HIT payload)
```

Daily file-history curation uses `os.curation.*` / `os.git.*` plans under user rules — still **routine lane**, never chat dumps.

---

## Twofold console cache (plans, not logs)

See [`SI_TWOFOLD_CACHE.md`](SI_TWOFOLD_CACHE.md). Cache A stores topic-assignment plans from sanitized log **deltas**; Cache B stores OS ToolPlans. Chat transcripts never become HIT payloads. Annotation is a local overlay — IRC stays append-only.

Hugging Face **libraries** (Apache-2.0) may ship in apps with attribution; **model cards** govern weights; **Hub inference must not** sit on the SI request path. Prefer commercially clear embedders if ONNX assist is added later on the server only.

## Preprocessor toolchain (first-pass before big inference)

**Goal:** Prefer **cheap, local, open analyzers** that turn messy user text into `template_id` + slots **before** any inference path that might touch large caches or hosted backends.

| Stage | Role | Notes |
|-------|------|-------|
| 1. Normalize | Strip chrome, lower noise, detect CLI vs NL | Deterministic |
| 2. First-pass analyzers | Intent / entity / path / package extractors | OSS libs on **full OS**; stubs / light rules on Profile C |
| 3. `si_classify` | Map to `template_id` + slots | MCP; agent = user |
| 4. `si_cache_lookup` | local → LAN → distro | Compact plan HIT |
| 5. Miss backends | Local OS planner first; hosted URL ops-only | Auto `si_cache_put` of **plan**, not prompt |

Preprocessors shrink what ever reaches step 5 — the main defense against “massive cache” growth.

---

## Toolchain split — vendored OSS vs native ClevOS

Clear ownership; no large binary vendoring into git this pass (pointers / package lists only).

| Kind | What | Examples | Update path |
|------|------|----------|-------------|
| **Vendored / packaged OSS SI·ML tools** | Well-known open-source analyzers, tokenizers, local planners, optional small models | Distro packages, Flatpak, IPFS-pinned releases, apt | Upstream release cadence; OS image / IPFS CID; **not** raw blobs in desktop git |
| **Native ClevOS OS-routine tools** | What we build and own | MCP `os_*`, `os.git.*`, `si_classify` / `si_cache_*`, curation workers | clevos / relay-gateway releases; seed JSON in-repo |

**Rule:** OSS toolchain **prepares context**; native MCP tools **execute OS policy**. Cache stores plans that name **native** MCP tools. Vendored analyzers never become a private agent side-channel — anything that mutates the OS still goes through [`SI_OS_MCP.md`](SI_OS_MCP.md).

---

## Shell (Profile C) vs full OS feature matrix

| Capability | Profile **C** (web / lean) | Profile **A** / gateway appliance (full OS) |
|------------|----------------------------|-----------------------------------------------|
| Distro **seed** HIT (compact plans) | **Yes** — bundled `si-cache/` | **Yes** |
| Local durable SI store | Optional / via remote gateway | **Yes** (default with server) |
| LAN peer cache + IRC warm | No mandatory daemon | **Yes** |
| Heavy OSS SI/ML preprocessor libs | **No** (keep lean — [`LEAN_BUDGETS.md`](LEAN_BUDGETS.md)) | **Yes** — standard toolchain |
| Local OS planner on miss | Via gateway if present; else limited | **Yes** (M6) |
| IPFS for bulky blobs / tool packages | Pointers OK; Kubo optional | **Default on** |
| Chat transcript in git | **Never** | **Never** |
| Native `os_*` / `os.git.*` MCP | Via gateway endpoint when available | **Yes** |
| Auto git curation worker | Rules via gateway MCP; Settings UI later; no extra daemons on C | **C2 MCP** daily default; **C3** real FS worker |

Profile **C** must remain the lean front door: seed + classify/lookup against a reachable gateway is enough. Full OS ships the richer offline preprocessor + mesh stack without forcing that cost onto web-only installs.

---

## Alignment checklist

- [x] MCP-only agent = user ([`SI_OS_MCP.md`](SI_OS_MCP.md))  
- [x] Offline-first: seed → local → LAN before hosted backends ([`SI_ROUTINE_CACHE.md`](SI_ROUTINE_CACHE.md) · [`SI_OS_CURATION.md`](SI_OS_CURATION.md))  
- [x] Product language **SI**  
- [x] Git = references; bulky = tip-local / LAN / IPFS  
- [x] Cache **plans**, not megaprompts  
- [x] Separate chat chrome from routine records  
- [x] Twofold: Cache A topics + Cache B plans; never cache chat logs as HITs ([`SI_TWOFOLD_CACHE.md`](SI_TWOFOLD_CACHE.md))  
- [x] Seed **24** includes Finder + file-history curation templates  
- [x] No large binary vendoring in-repo this pass  

---

## Cross-links (implementers)

- Routine template keys + M0–M6: [`SI_ROUTINE_CACHE.md`](SI_ROUTINE_CACHE.md)  
- Twofold Console (outbox / overlay / jobs): [`SI_TWOFOLD_CACHE.md`](SI_TWOFOLD_CACHE.md)  
- Curation + IPFS pointers (daily default): [`SI_OS_CURATION.md`](SI_OS_CURATION.md)  
- MCP catalog: [`SI_OS_MCP.md`](SI_OS_MCP.md) · gateway [`../../relay-gateway/docs/CLEVOS_OS_MCP.md`](../../relay-gateway/docs/CLEVOS_OS_MCP.md)  
- Fleet mesh + thin-repo free ride: [`FLEET_MESH.md`](FLEET_MESH.md) § Rules-compliant “free ride”  
- Phase checklist: [`../PHASES.md`](../PHASES.md) Phase **10** / **16**
