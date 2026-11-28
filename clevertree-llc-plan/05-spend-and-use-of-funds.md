# What we spend money on

Assumption: **zero salaries**. Build in Cursor; run on Relay network + existing Relay libraries; pay only vendors and per-case humans.

## Spend categories

| Category | What it buys | Priority |
|---|---|---|
| **Infrastructure** | **Metered AI providers** (Groq / Bedrock / peers — text, ASR, VL, video), **object storage for ticket audio + stills** (prefer **Bunny** or peer for $/GB; S3-compatible OK — do not pin blobs on Relay nodes), bandwidth, SMS/phone verify, push, error monitoring | P0 — real burn of free campaign; AI + storage scale with use |
| **Inbound VoIP (future)** | Twilio-class / SIP minutes so shop-published numbers land in the **same automated ticket pipeline** (speech → Evidence → Project). **Not** a staffed call center. Worth funding once web/app tickets prove quality — fully automatable, metered spend, fits zero-payroll | P2 until tickets+Projects are proven; then P1 as growth infra |
| **Spot / bench GPUs** | **Not a product path** — abandoned A30 / batch-GPU plan ([`09-rackspace-spot-vision-prototype.md`](09-rackspace-spot-vision-prototype.md)). Do not budget a vision GPU fleet | — |
| **Batched agent scratch** (coming soon) | Ephemeral CPU disks for clone+test or encode jobs; **coding-model API tokens**; tear-down after publish — **not** a realtime IDE fleet ([`10-batched-agent-work.md`](10-batched-agent-work.md)) | P1 as coding/docs/media Projects open |
| **Reliable CPU hosting** | On-demand, reserved, or local/colo when gifts cover more capacity. Still no user paywall | P1 if gratuities support it |
| **Relay / mesh ops** | Keep fleet healthy; domains/TLS; maybe extra capacity if case photos spike | P0 |
| **App store / platform fees** | Apple / Google developer accounts, store cut on any IAP later (prefer no consumer IAP) | P1 |
| **Advertising** | Only after pilot metrics; GA + Israel local; avoid burning cash before cost-per-settled-case is known | P2 (pilot: near zero) |
| **Formation & compliance** | GA LLC fee, registered agent, operating agreement lawyer pass, privacy/terms, insurance | P0 at start |
| **Payments** | Processor fees on voluntary gratuities, if we ever take them. No card is required to use the product | Later, when a tip control exists |
| **Per-case humans** | Paid only when someone tips that person. Not a salary and not a required settlement fee | When gifts exist |
| **Accessibility / design** | Not a salary — time in Cursor; optional contractor paid per deliverable if needed | As needed |
| **Salaries / office / benefits** | **$0** by design | — |

## What we do **not** spend the raise on

- Hiring a product/engineering team  
- Fancy office  
- “Brand agency” before retention is real  
- Buying pro supply with huge lead subsidies before dossier quality works  
- Building billing/collections for **local businesses** as a primary AR system (they stay $0 by default)  

## Monetization caution

The service is free forever for shops and for people. No subscription, and no fee after a quota. A gratuity is voluntary, after a good experience, for the person, the AI, or both — it helps cover **servers + metered AI**. We intend to **show incurred $/request** after successful work. Even $1 a month from everyone would ask people the product did not help, and would likely raise less than gifts from people it did. Do not study a shop invoice as a backup. Public educational AI gifts belong with a **future 501(c)(3)** (e.g. QuizGate Educational Foundation); MyProblem tips remain Clevertree LLC gratuities — not claimed as deductible charity until a recognized nonprofit says otherwise.

## Campaign math (fill with real numbers)

```
monthly_provider_AI + sms + storage + CPU_hosting + ads
───────────────────────────────────────────────────────  is carried by
voluntary gratuities + the raise
```

Help that nobody tips is still help. A missing gift is not a failed invoice. Loose fraud is a **planned** tax on the left side.

## Use-of-funds sketch for a small angel check

Order of burn (illustrative, not a raise ask):

1. Formation, bank, processor setup, basic insurance, lawyer pass on OA + terms  
2. Backbone credits large enough for GA + Israel free depth  
3. Phone verify + minimal anti-abuse  
4. Store listings / domain / TLS  
5. Small local ads **only after** organic pilot shows dossier→bid  
6. Reserve for chargebacks and refunds of junk leads  
7. **Later:** inbound VoIP minutes + recording storage — only after ticket intake is solid; pitch as automatable infra that turns dial-by-habit customers into the same tickets (see `02-vision-product.md`)  

## Clarification: we do not take shop phone calls today

SMS/phone verify in the table is **account / anti-abuse**, not answering the plumber’s line. Business relief today = **website → MyProblem ticket** (audio + stills). VoIP answering is explicitly **future**.

## Founder “pay”

If founders need cash: take it as the **same class of per-settlement operator cut** documented in the operating agreement — or a temporary member draw disclosed to investors with the dual ROI column (zero draw vs modest draw). Do not hide living costs inside “infra.”
