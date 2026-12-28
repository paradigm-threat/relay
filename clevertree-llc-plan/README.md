# Clevertree / MyProblem plan (Georgia)

**Shared mission:** [`00-mission.md`](00-mission.md) — Clevertree LLC incubates a planned umbrella nonprofit for high-quality SI / AI as a **public utility** (water / electricity / trash): **free for the public forever**; **fees only for private use** (compete with existing chatbots). The nonprofit is not formed. Stack starts with **Clever Tree OS** + **Relay** (WebSocket-linked networks, public channels). Largest cost barrier: **lack of competition in inference backends**.

**Brand:** MyProblem — **[myproblem.app](https://myproblem.app)** (registered; Vercel). Legal entity today may still be **Clevertree LLC** where filings require it; do **not** claim a filed 501(c)(3) until it exists.

Relay-native, no-salary company: public problem-solving SI forever free → no card expected for public use → voluntary gratuity and/or **private-use fees** where a paid lane competes with chatbots → no payroll pool. **SI runs on metered providers** (Groq / Bedrock / peers — including audio/video); **no batch GPU fleet**. Tips and private-lane revenue help cover **servers + AI $/request** (we publicize costs). Partner outreach to inference providers is part of the nonprofit utility path.

## Virtues

| Virtue | Meaning |
|---|---|
| **Max and simple** | Full help behind few modes. Free for everyone — anonymous first, no paywall or restricted tier. Free forever — no fee later, no subscription trap. Not a maze shaped for developers, and not locked behind premium. |
| **Thorough over instant** | Deferred Projects wait for capacity so investigations stay complete. |
| **No card expected** | Using the service never becomes a bill. Tips are voluntary after good help. |
| **Silence is allowed** | A shop may ignore a request. No timer, no score, no duty to answer. |

## Documents

| # | File | Contents |
|---|---|---|
| 00 | [00-mission.md](00-mission.md) | Nonprofit public SI utility — five-point directive for all public copy |
| 01 | [01-competition.md](01-competition.md) | Exact vs close competitors; free AI / image scan; **inference-backend** cost barrier |
| 02 | [02-vision-product.md](02-vision-product.md) | Product loop; **Problems not chats**; Projects; **local KB**; free policy; economics |
| 03 | [03-investors-and-test-pools.md](03-investors-and-test-pools.md) | How to raise; GA + Israel pilots |
| 04 | [04-georgia-llc.md](04-georgia-llc.md) | Forming the new GA LLC (not reviving AZ) |
| 05 | [05-spend-and-use-of-funds.md](05-spend-and-use-of-funds.md) | Infra, ads, stores; $0 salaries |
| 06 | [06-infrastructure.md](06-infrastructure.md) | Relay tip SoT, anon UUID, Bunny/S3 media, backbones |
| 07 | [07-step-by-step.md](07-step-by-step.md) | Phased checklist from paper → pilot → raise |
| 08 | [08-realtime-vision-infra-cost.md](08-realtime-vision-infra-cost.md) | Capture→queue→providers; metered AI $$$; publicize costs |
| 09 | [09-rackspace-spot-vision-prototype.md](09-rackspace-spot-vision-prototype.md) | **Abandoned** Spot A30 vision prototype (stub → archive) |
| 10 | [10-batched-agent-work.md](10-batched-agent-work.md) | **Coming soon:** batched coding/docs/media vs realtime Cursor/Codex; resource needs |

## Copies

| Where | Path |
|---|---|
| Dev machine | `/home/ari/dev/relay/clevertree-llc-plan/` |
| NAS (home share, **not** public) | `/mnt/nobiserv/clevertree-llc-plan/` |

Sync:

```bash
rsync -a --delete ~/dev/relay/clevertree-llc-plan/ /mnt/nobiserv/clevertree-llc-plan/
```

**Product batch SoT (phases, Cursor, shared queue):** [`../../myproblem/docs/batch-phases.md`](../../myproblem/docs/batch-phases.md)

## Related context (not in this folder)

- Old Clevertree financing spam lives on `ari.asulin@gmail.com` (Gmail MCP); Nov 2022 AZ Clevertree Solutions LLC is terminated — unrelated to the MyProblem brand.  
- Relay code: siblings under `~/dev/relay/` (`relay-gateway`, etc.).
