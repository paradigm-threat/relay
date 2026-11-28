# Step-by-step plan

Ordered path from “docs on disk” to GA + Israel pilot to optional raise.

**Product batch phases (SoT):** [`../../myproblem/docs/batch-phases.md`](../../myproblem/docs/batch-phases.md) — Phase 1 Cursor-as-batch (shared queue, all Relay sites); Phase 2 CPU + providers. LLC phase numbers below are entity/pilot checklist; do not confuse LLC “Phase 2 build” with product automation go-live.

## Phase 0 — Paper (now)

- [x] Competition landscape (`01-competition.md`)  
- [x] Vision / product (`02-vision-product.md`)  
- [x] Investor approach + test pools (`03-investors-and-test-pools.md`)  
- [x] Georgia LLC notes (`04-georgia-llc.md`)  
- [x] Spend categories (`05-spend-and-use-of-funds.md`)  
- [x] Infra options (`06-infrastructure.md`)  
- [x] Realtime vision $$$ (`08-realtime-vision-infra-cost.md`)  
- [x] Spot A30 vision prototype **abandoned** (`09` stub → `abandoned/`) — providers-only AI  

- [x] Brand lean: **MyProblem** / **myproblem.app** (businesses $0 forever preferred; clevertree.ai retired)  
- [x] Register **myproblem.app** + coming-soon site on Vercel (GitLab deploy)  
- [x] Georgia SOS name search for **Clevertree** (2026-11-08: no data found; confirm at filing)  
- [x] File Articles for **Clevertree LLC** on eCorp (2026-11-08) — SOS confirmation email + receipt PDF on `ari.asulin@gmail.com`; eCorp user **Protricity**  
- [ ] **Acceptance + Certificate of Organization** (not yet in Gmail as of 2026-11-08 evening)  
- [ ] EIN + business bank after acceptance  
- [ ] One-page investor teaser (after pilot metrics, or soft pre-ask)  

## Phase 0.5 — Provider AI path (no GPU fleet)

See [`../../myproblem/docs/providers-ai.md`](../../myproblem/docs/providers-ai.md), **Projects** [`../../myproblem/docs/projects.md`](../../myproblem/docs/projects.md), [`08-realtime-vision-infra-cost.md`](08-realtime-vision-infra-cost.md), and product [`../../myproblem/docs/batch-phases.md`](../../myproblem/docs/batch-phases.md). Historical A30 benches: [`09-rackspace-spot-vision-prototype.md`](09-rackspace-spot-vision-prototype.md) (abandoned).

1. Wire Groq / Bedrock (and peers) for ASR + text decide + VL on stills  
2. Deferred video → provider video understanding (or frames → VL)  
3. Log **$/request**; surface after successful work (UX intent)  
4. Eval sheet: correct / accurate / fast / $ — switch models when underperforming  
5. Cap early sprint on **API credits** only — do **not** spin GPU workers  

**Exit:** Cheap-default path works for pilot tickets; escalate path + KB write proven; costs visible.

## Phase 1 — Entity and rails

1. ~~Confirm Georgia LLC name available~~ — **Clevertree LLC**  
2. ~~File Articles~~ — submitted eCorp 2026-11-08 (confirmed by SOS email); **still awaiting acceptance + certificate**  
3. EIN; business bank account; optional DBA **MyProblem**  
4. Draft operating agreement (no-salary + distribution + Relay license language)  
5. Privacy policy + terms (**Terms** + **Privacy** live on myproblem.app; not a clinic; photo retention)  
6. Basic insurance quote  
7. Stripe (or similar) account in LLC name — test mode  

## Phase 2 — Build pilot (Cursor + Relay)

1. PWA: **Problem list/detail** — live camera / What is this / Find help / Voice (inputs attach to a Problem)  
2. **On-device frame gate** (clarity + uniqueness) + **server rate limit** on accepts; shared provider budget — busy copy when capacity/budget is tight (**no paid lane**)  
3. Problem schema on **Relay tip** (`ticket_uuid`); Intake **cache + enqueue**; **anon default** + free recover email ([`../../myproblem/docs/anonymous-tickets.md`](../../myproblem/docs/anonymous-tickets.md)); tip/KB git writes only in batch  
4. Realtime agent = **smart-enough capture** (stills only on live path; deferred video → Batch inbox); audio → Bunny (per-repo upload source); first provider ASR + LLM retranscription gate  
5. **Project batch** drains shared queue ASAP — **Phase 1 Cursor**, **Phase 2 CPU + providers**; **KB first**; stronger-model escalate after miss → KB write; **publicize $** ([`../../myproblem/docs/batch-phases.md`](../../myproblem/docs/batch-phases.md) · [`../../myproblem/docs/providers-ai.md`](../../myproblem/docs/providers-ai.md))  
6. Image preprocess + agent returns **Problem patches** + combine/split (coach live; deep patch in Project)  
7. Each Problem as Relay tip (or Relay-linked store)  
8. Legal-stop fields on the Problem every update  
9. Provider “open Problem” link + bid/decline (always optional beside Project)  
10. Notify: anon in-app poll; email/push when recover email or account attached  
11. Soft caps / TTL for unclaimed silent anon tickets; object-storage $/GB in infra burn  
12. **Local KB:** redacted publish from Projects; GA/Israel partition; channels by unique id  
13. Phone verify; soft daily budgets  
14. Accessibility pass (screen reader, contrast, large targets)  

**Verticals locked for pilot:** e.g. plumbing leak / fixture + glasses frame only.

## Phase 3 — Georgia soft launch

1. Pitch 5–15 local businesses: **$0 application, free forever** — website→ticket deflection (we do **not** answer their phone yet) + dossier when real; zero obligation to reply  

2. Zero billing setup for them; dashboard for incoming Problems / deflect stats  
3. Seed consumers with no ads (friends, Nextdoor carefully, local groups)  
4. Log: scans, solo close (never called the shop), dossiers sent, opens, accepts, voluntary gratuities, backbone $  

**Exit criteria to expand:** businesses stay because unsure traffic lands in tickets instead of ringing the desk; consumers resolve alone or hand off with a file; cost per useful scan known without invoicing shops. Revisit **inbound VoIP** only after that loop is proven.

## Phase 4 — Israel soft launch

1. Brother activates as bounty / settlement-cut operator  
2. Hebrew (or bilingual) simple UI strings  
3. Same verticals; local provider list  
4. Compare trust / stop-language / conversion to GA  

## Phase 5 — Raise or don’t

**Raise** if: unit economics sketch works and free depth is the bottleneck.  
**Don’t raise** if: providers won’t bid from dossiers — fix product first.

Raise materials: one pager + this folder + live metrics from Phases 3–4. Instrument per `03-investors-and-test-pools.md`.

## Phase 6 — Aggressive free campaign (post-metrics)

1. Increase backbone budget  
2. Light ads in GA / Israel  
3. Keep fraud loose; watch cost curves weekly  
4. Kill or throttle if settled-match revenue cannot cover free burn within agreed runway  

## Phase 7 — Later (explicitly out of pilot)

- More trades  
- Licensed video consults paid per case  
- Image-gen explain features at scale  
- Second legal entity if Israel/EU volume demands it  
- Health beyond stop-and-redirect only with counsel + insurance  

## Decision log (fill as you go)

| Date | Decision | Why |
|---|---|---|
| 2026-11-07 | Docs folder created; NAS sync on nobiserv home (not public) | LLC plan workspace |
| | Georgia not Arizona revive | AZ entity terminated |
| | GA + Israel first tests | Home LLC + brother on ground |
| | No salaries | Vision + investor ROI story |
| 2026-11-07 | Context = Problem (Jira-like), not chat window | Combine/split; brief compiler; Relay tip per Problem |
| 2026-11-07 | *(Historical, abandoned)* Phase 0.5 Rackspace Spot benches | SJC A30 GPU Spot + IAD/LON CPU; superseded 2026-11-25 by providers-only AI (Spot retired 2026-11-26) |
| 2026-11-07 | **Projects** = deferred batch investigation (primary) | Realtime = ticket capture only; see myproblem `docs/projects.md` |
| 2026-11-07 | **Shared local KB** + place / Wi-Fi channels | GA/Israel only; redacted public docs; see myproblem `docs/knowledge-base.md` |
| 2026-11-07 | No on-demand frontier; Bedrock = rare batch escalate | Capture → queue → batch ASAP; see `docs/backbone-escalate.md` |
| 2026-11-08 | KB = primary learning (git Markdown, PT categories) | Check KB before escalate; research/Bedrock write KB; browser honesty; LLM tweaks = vision/function only |
| 2026-11-08 | KB = problem-solving only; no boost; no web cache | Speculative user+AI; local resources + DIY; re-test/refine/don’t forget; site+terms copy |
| 2026-11-08 | Nearly-free website KB + coding assist planned | Vercel free + DNS; LLM build/deploy; providers/MCP; MyProblem site-build coming soon |
| 2026-11-08 | Batched agent work (vs realtime IDE) | Plan `10`: thorough Project coding/docs/render; ephemeral CPU scratch; major coming-soon site copy |
| 2026-11-08 | Public **/privacy** + Terms filing-status wording | PII client-held policy on site; Articles pending SOS accept |
| 2026-11-07 | Anon tickets + Relay tip SoT + Bunny/S3 audio | Free recover email; no **realtime** server video (deferred Batch inbox OK); see `docs/anonymous-tickets.md` |
| 2026-11-19 | Product batch phases SoT | Phase 1 Cursor-as-batch (shared queue); Phase 2 CPU + providers; no paid lane; see `myproblem/docs/batch-phases.md` |
| 2026-11-25 | Providers-only AI | Abandon Spot A30 / batch GPU (Spot retired 2026-11-26); Groq/Bedrock/peers; Linode `pub1`; publicize $/request; see `myproblem/docs/providers-ai.md` |
| 2026-11-07 | Israel competition refresh in `01` | Hendiman / DontSearch / AI Trust; LLM stack same as US |
