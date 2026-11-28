# Vision + investigation infra cost — providers only

**Goal:** Accept camera / near-video bandwidth, turn it into usable frames + OCR + context, with accuracy approaching today’s frontier vision — via **metered API providers** (Groq / Bedrock / peers), not a self-hosted GPU fleet.

**Honesty first:** Running frontier-class multimodal reasoning on **every** frame (or as an on-demand product LLM) is not economically “unlimited free.” MyProblem stance:

1. **Aggressive frame selection** (most bandwidth never becomes a model call)  
2. **Smart-enough realtime** — capture questions / requirements / photos only  
3. **Queue JIRA-like ticket by status** → **batch investigate** ASAP (**region KB git + tip context first**)  
4. **Providers** for ASR, VL, video, and think — prefer cheap models; **switch / escalate** when underperforming  
5. **Write useful research + escalate residue into the KB** (git Markdown) — knowledge compounds in KB, not custom training ([`../../myproblem/docs/knowledge-base.md`](../../myproblem/docs/knowledge-base.md) · [`../../myproblem/docs/providers-ai.md`](../../myproblem/docs/providers-ai.md))  
6. **Publicize $/request**; tips/donations cover servers + metered AI  

Canonical product docs: [`../../myproblem/docs/projects.md`](../../myproblem/docs/projects.md) · [`../../myproblem/docs/backbone-escalate.md`](../../myproblem/docs/backbone-escalate.md) · [`../../myproblem/docs/providers-ai.md`](../../myproblem/docs/providers-ai.md).

**Abandoned:** Spot A30 / HF-on-GPU benches — [`09-rackspace-spot-vision-prototype.md`](09-rackspace-spot-vision-prototype.md).

---

## Pipeline (what actually runs)

```
Phone camera (live preview stays on device)
  │  app scores clarity + uniqueness; client token bucket
  │  only clear/unique frames upload (not raw 30 fps)
  ▼
Regional ingest (US + IL/EU) — CPU Intake
  │  auth + **server rate limit** (reject/slow extras)
  │  attach to Problem ID — capture coach patches ticket fields
  ▼
Ticket packaged → Project status queue (JIRA-like)
  ▼
Batch investigator (Cursor Phase 1 / automated Phase 2)
  │  region KB git + cache (miss → continue)
  │  allowed browser / maps research (honest walls)
  │  Groq / Bedrock / peers: ASR + VL + video + mid LLM (+ optional image gen)
  │  commit public lessons to KB; log **$/request**
  │  structured Problem patch + InvestigationUpdate + media Evidence
  │
  ├─ confidence high → done (stay cheap)
  └─ still stuck (math / lang / hard VL / legal gold)
        ▼
     Stronger provider escalate — thin slice
        ▼
     Write gold onto Problem + answer/media cache + **KB Markdown**
```

**Photo / video analysis:** provider APIs inside Projects — not on-demand Midjourney/Claude-vision UX for every frame. Same economics as text escalate: unique miss → cache → publicize cost.

### Feature: on-device frame gate + server rate limit

Unchanged product contract: client drops junk; server rate-limits accepts. See MyProblem capture docs.

---

## Cost model (order of magnitude)

| Workload | Ballpark | Notes |
|---|---|---|
| Cheap text decide (Groq / Haiku-class) | ~$0.0001–0.005 / call | Spam gray-zone, short summaries |
| Stronger text (Sonnet-class) | ~$0.005–0.02 / call | Escalate slice |
| ASR (Groq Whisper-class) | fractions of a cent / short clip | Batch only |
| Provider VL / short video | cents → ~$/min | Prefer shortlisted frames / short clips |
| Intake CPU hosting | Linode Shared/Nanode VM | Always-on cache/enqueue + Ergo IRC |
| Object storage (Bunny) | $/GB-mo | Audio + stills |

**Pilot (2-region) intuition:** tens to low hundreds $/mo AI at early scale if KB-first + cheap defaults hold — not a second SaaS GPU bill. Revisit when logged `$/request` totals are real.

**Vs abandoned A30 path:** Self-hosted GPU hours plus ops/tear-down are **out of scope**. Do not plan product burn on a GPU batch server.

---

## Capacity honesty

Everyone shares Intake + provider budget. **No paid lane.** Busy → honest wait / enqueue. Gifts may fund more reliable CPU or a larger API budget — same users.

---

## Related

- Spend: [`05-spend-and-use-of-funds.md`](05-spend-and-use-of-funds.md)  
- Infra sketch: [`06-infrastructure.md`](06-infrastructure.md)  
- Steps: [`07-step-by-step.md`](07-step-by-step.md)  
- Product phases: [`../../myproblem/docs/batch-phases.md`](../../myproblem/docs/batch-phases.md)  
