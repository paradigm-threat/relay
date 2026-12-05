# SI routine cache (edge pattern)

**Status:** Architecture / product plan — runtime store + HTTP still stub (`RELAY_INFERENCE_CACHE=1` in `relay-gateway`).  
**Product language:** Always **SI** (system intelligence). Do not say “AI” in clevos / Relay product UI or user-facing docs. External products (e.g. Fastly **AI** Accelerator) may be cited by their real names when comparing designs.

**Related:** [`../VISION.md`](../VISION.md) · [`FLEET_MESH.md`](FLEET_MESH.md) · [`CHAT.md`](CHAT.md) · Phase **10** in [`../PHASES.md`](../PHASES.md) · gateway stub `relay-gateway/src/inference_cache.rs`

---

## Intent

Narrow context-based asks to the most commonly requested **routines** — starting with **basic OS routines** (everything an OS could reasonably be asked to do). **Cache all requests.** When someone asks in the console / Chat and the ask matches a **common cached OS routine**, answer **immediately**, even when variables differ (filenames, paths, device names, …) as long as the **scenario / routine template** matches.

Uncached questions go to **built-in backends** (no user configuration). If the OS layer does not know, high-quality backends answer, then the result is **cached**. Asks that are not OS-level routines are still cached by the best available means in the **OS-level distribution repo** (distributes OS files + cached SI requests). Across Relay generally: when backends are used and a question is common, the cache appears in-repo / DB so later hits are immediate.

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

Same product shape we want: **edge hit → immediate answer; miss → backend → store → next ask is a hit.** Difference: Fastly keys primarily on **prompt meaning**. clevos / Relay keys primarily on **routine template + variable slots** (deterministic OS scenarios), with optional semantic assist for free-form phrasing (**proposed**).

---

## Design: routine template key + variable slots

```
User ask  →  Normalize / classify  →  Routine template id + slots
                                      │
                         ┌────────────┴────────────┐
                         │ local / LAN / distro     │
                         │ SI routine cache lookup  │
                         └────────────┬────────────┘
                              HIT │         │ MISS
                                  ▼         ▼
                           Instant reply   Built-in backends
                                           (no user config)
                                                │
                                                ▼
                                         Write cache (+ distribute)
```

### Template key (**proposed**)

Canonical id for a scenario, independent of wording and of slot values:

| Example ask | Template id (**proposed**) | Slots |
|-------------|----------------------------|-------|
| “Delete `~/Downloads/old.zip`” | `os.fs.delete` | `path` |
| “Move that file to Desktop” | `os.fs.move` | `src`, `dst` |
| “What’s using port 8080?” | `os.net.port_owner` | `port` |
| “Install Firefox” | `os.pkg.install` | `package` |
| “Explain this error log” (not an OS routine) | *(non-OS)* → general SI cache in distro repo | free-form / semantic |

**Hit rule:** same `template_id` (and compatible schema version) → **HIT**, then **rebind** slot values into a cached response / action plan. Do **not** require exact prompt text.

**Proposed vs Fastly:** Fastly ≈ soft semantic match on full prompt. Relay OS path ≈ **exact template id** + slot fill-in (safer for destructive OS actions). Free-form / non-OS may still use semantic similarity (**proposed** secondary path).

### Variable slots

- Typed slots: `path`, `glob`, `port`, `package`, `service`, `device`, …
- Responses and tool plans stored as **templates** with placeholders (`{{path}}`), rendered on hit.
- Safety: high-risk templates (`os.fs.delete`, `os.sys.reboot`, …) may require confirm even on cache HIT (**proposed**).

---

## Edge hit path (console / Chat)

1. Console or Clevertree Chat (Profile C) receives an SI ask.
2. Classifier maps to `template_id` + slots (or “non-OS / general”).
3. Lookup order (**proposed**):
   1. **Process / tip-local** hot cache  
   2. **LAN fleet** SI cache (`relay-gateway` mesh service — Phase 10)  
   3. **OS distribution repo** bundled / synced cache (git + optional IPFS)  
4. On HIT: return immediately; surface a truthful status chip when Settings / UX supports it (`SI cache: local` / `LAN` / `distro` — never fake inference).
5. Profile **C** stays lean: no mandatory mesh daemon; web can still consume **distro-bundled** cache and remote Chat backends.

## Miss path

1. Try **OS-local knowledge** (routines the appliance already implements).
2. Else call **built-in backends** shipped / configured by Clevertree — **no end-user API-key setup** for the default path (**proposed**).
3. On success: write entry (template + slots schema + rendered or templatized answer / tool plan).
4. Promote common entries into the **OS-level distribution repo** and/or LAN peers so the next machine (or reboot) hits cold-start less often.

---

## Where cache lives

| Layer | Role |
|-------|------|
| **Gateway SI cache** | LAN / node store + HTTP (today: stub behind `RELAY_INFERENCE_CACHE`) |
| **OS distribution repo** | Ships OS files **and** curated / aggregated cached SI requests for common routines |
| **Fleet IRC mesh** | Discovery, history continuity, future cache invalidation / warm signals ([`FLEET_MESH.md`](FLEET_MESH.md)) |
| **Chat / SI UI** | Consumer; Settings → **SI & Fleet** shows truthful connection / cache capability |

Broader Relay principle: **common backend answers become durable cache** (repo and/or DB) so peers and future sessions answer immediately. Same pattern as Fastly’s edge HIT, applied to git-native distribution + fleet mesh—not only to a CDN POPs product.

---

## Privacy & safety (**proposed** defaults)

- Do **not** put secrets, home-directory listings, or personal file contents into **public** distro cache entries.
- Slot values that look like PII / absolute home paths are **redacted or local-only** before promotion to shared distro / public peers.
- LAN mesh cache is **fleet-scoped**; public Ergo / catalog promotion is opt-in and curated.
- Destructive routines: cache the **plan**, not silent auto-execute, unless the user already confirmed an equivalent action in-session.
- Settings **SI & Fleet**: mesh / cache status chips only when verified; never invent “SI processing” (**UX kit** / Profile D S38).

---

## Mapping to current architecture

| Piece | Exists today | Gap |
|-------|--------------|-----|
| Product focus “100% SI” | `VISION.md`, Phase 10 | Routine-template model was underspecified |
| IRC + LAN mesh | Local Ergo + gateway HELLO/RESYNC | Multi-machine / mDNS still open |
| `inference_cache` | Gateway stub + env flag | No store, HTTP, template keys, or Chat wiring |
| Chat embed | Phase 8 → clevertree.chat | Does not yet prefer local/distro cache |
| Settings SI & Fleet | UX kit / stubs | Cache HIT/MISS chips not wired |
| Distro / GitFS / IPFS | Phase 13 | No SI cache objects in OS distribution repo yet |

**Greenfield:** classifier, template catalog, templatized responses, distro promotion pipeline, backend-miss orchestration, privacy redaction.

---

## Open product choices

See clarifying questions returned with this plan (promotion policy, confirm-on-HIT, semantic vs template-only for OS, which backends are “built-in,” public vs LAN-only default). Defaults assumed in docs are marked **proposed**.

---

## Cross-links (implementers)

- Profile C console / Chat: [`CHAT.md`](CHAT.md), home `/chat/` · Settings IA: UX kit **SI & Fleet**
- Fleet: [`FLEET_MESH.md`](FLEET_MESH.md)
- Gateway enablement: `scripts/enable-fleet-mesh.sh` → `RELAY_INFERENCE_CACHE=1`
- Do **not** flip Profile D `HOME=yes` as part of this work
