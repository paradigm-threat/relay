# Parking clevos.app

**Goal:** Full Profile C web experience at **https://clevos.app/** → tip **`clevos-home`**.

## Live now (Vercel)

| Item | Value |
|------|-------|
| Team | `clevertrees-projects` |
| Project | **clevos** (`prj_zj8bgcdWHpUnCoEuLYRxUlMWKbpn`) |
| Production alias | **https://clevos-five.vercel.app** |
| Deploy root | [`../web/`](../web/) |

Redeploy:

```bash
cd /home/ari/dev/relay/relay-os
./scripts/sync-web.sh
cd web && vercel --prod --yes --scope clevertrees-projects
```

## Domain status (ops next)

- **clevos.app** is **not available** to register (already taken / owned elsewhere).
- Adding it to this team failed with `domain_already_exists` (different Vercel context or registrar).
- Until ownership is transferred or a new domain is chosen, use **https://clevos-five.vercel.app** as the public Profile C URL.
- Launcher default remains `https://clevos.app/` in docs; override with `RELAY_WEB_URL=https://clevos-five.vercel.app/` until DNS lands.

**Registry check 2026-12-05 (RDAP, `.app` registry):** registered **2026-12-05** (expires 2027-12-05) via **Namecheap**, status `add period` + `client transfer prohibited`, nameservers `ns1/ns2.vercel-dns.com`, registrant redacted. DNS currently **SERVFAIL** (delegated to Vercel DNS but no zone answers). Not present in `clevertrees-projects` domains and not attached to project `clevos`. Ownership is **unconfirmed** — if this registration is yours, it is likely sitting in another Vercel account/team, which also explains `domain_already_exists`.

### Next ops steps

1. Confirm who owns **clevos.app** (registrar / other Vercel team) and transfer or release.
2. Or pick an alternate (`clevos.dev`, `getcleavos.app`, …) and `vercel domains add`.
3. Point apex + `www` at project **clevos** (`clevertrees-projects`).
4. Update launcher / park catalog `productionUrl` when live.

### When domain is owned

```bash
vercel domains add clevos.app --scope clevertrees-projects
# point DNS / nameservers per Vercel dashboard
```

Suggested catalog shape for later master merge:

```json
{
  "id": "clevos-home",
  "domains": ["clevos.app", "www.clevos.app"],
  "productionUrl": "https://clevos-five.vercel.app"
}
```

## Local until custom domain is live

| Service | URL |
|---------|-----|
| Unified home | `http://127.0.0.1:8090/` |
| Notepad | `http://127.0.0.1:8090/notepad/` |
| Movies | `https://flashbackrepository.org/` |
| Production (Vercel) | `https://clevos-five.vercel.app/` |

See [`../scripts/run-clevos-local.sh`](../scripts/run-clevos-local.sh).

## UX kit

Drop designer assets under [`../web/assets/ux-kit/`](../web/assets/ux-kit/) — see README there. Letter badges remain until kit lands.

## Stub catalog (this tree)

[`catalog/clevos-home.json`](../catalog/clevos-home.json) — draft for future relay-master merge.
