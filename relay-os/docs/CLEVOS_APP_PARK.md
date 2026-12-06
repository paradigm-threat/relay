# Parking clevos (Relay park on pub1 + Vercel mirror)

**Goal:** Full Profile C shell at a stable public URL. Brand apex **https://clevos.app/** on Linode DNS → pub1; canary park **https://clevos.relaygateway.net/**.

## Live now

| Surface | URL | Host |
|---------|-----|------|
| **Apex (Linode DNS → pub1)** | **https://clevos.app/** | Linode Domains `3798914` A `@` → `172.234.148.70`; park TLS `CN=clevos.app` (catalog `c61f710`) |
| **Relay park (canary)** | **https://clevos.relaygateway.net/** | `CNAME clevos` → `fleet.relaygateway.net` → pub1 `172.234.148.70` |
| Node tip vhost | https://clevos-home.pub1.relaygateway.net/ | Wildcard `*.pub1` → pub1 (no DNS or `domains[]` change needed) |
| Vercel static mirror | https://clevos-five.vercel.app | Project **clevos** / team `clevertrees-projects` (static `web/`, does not run the client hook) |

Verified 2026-12-05: launcher renders on the park (header, five app tiles, dock). TLS is Let's Encrypt `CN=clevos.relaygateway.net` (expires 2027-03-05). Unknown Hosts are still refused at TLS.

UX kit SVGs/tokens are mirrored under [`../tips/clevos-home/assets/ux-kit/`](../tips/clevos-home/assets/ux-kit/) (full kit including PNG mockups/wallpapers also in [`../web/assets/ux-kit/`](../web/assets/ux-kit/)). Shell SPA chrome (`clevos-wm.js` / CSS) and app hosts (`/console/`, `/si-chat/`, `/notepad/`, `/finder/`, `/settings/`, `/apps/`) live in the tip; the WM mounts them as in-document components (no app iframes). **Tip republish is required** before park serves the SPA shell + mounts. Finder roadmap (menus → search → IPFS hosted list): [`FINDER.md`](FINDER.md) · [`FINDER_SEARCH.md`](FINDER_SEARCH.md) — park picks up each pass only after tip republish.

## Architecture

```mermaid
flowchart LR
  browser[Browser]
  dns[Vercel_DNS_relaygateway.net]
  fleet[fleet.relaygateway.net]
  pub1[Linode_pub1_relay-gateway]
  tip[clevos-home_bare]
  browser --> dns
  dns -->|"CNAME clevos"| fleet
  fleet -->|"A 172.234.148.70"| pub1
  pub1 --> tip
```

- **Compute:** Linode (Akamai) — `pub1` **publisher full**, `mesh1` / `mesh2` **light mesh**. `fleet` A = pub1 only. Server profile: [`PROFILE_GATEWAY.md`](PROFILE_GATEWAY.md).
- **DNS for `relaygateway.net`:** Vercel DNS (team in `relay-gateway/relay.env` `VERCEL_TEAM_ID`). There are no Relay nameservers; parks CNAME/ALIAS to `fleet.relaygateway.net`.
- **Routing + TLS:** signed `relay-master` catalog `domains[]` → `/opt/relay/state/parked-domains.{json,txt}`; tip `.relay.yaml` `server.tls.plugin: park` admits the Host to the TLS allowlist. See [`RELAY_NETWORK_DNS.md`](../../relay-gateway/docs/RELAY_NETWORK_DNS.md).

## Moving parts (as deployed)

| Piece | Value |
|-------|-------|
| Tip source | [`../tips/clevos-home/`](../tips/clevos-home/) (monorepo subdirectory) |
| Tip repo | https://gitlab.com/clevertree/clevos-home (public) — `git subtree split` of the tip directory |
| `relay_root_commit` | `da3338b2947fce42cc5fb4beb0d60acc9c968423` |
| Catalog record | `relay-master/catalog/repos/clevos-home.json` + `.gitmodules` submodule (commit `1221f02`); local mirror [`../catalog/clevos-home.json`](../catalog/clevos-home.json) |
| `publish_origin` | `pub1.relaygateway.net`, branch `main` |
| DNS | `clevos.relaygateway.net CNAME fleet.relaygateway.net` TTL 60 (Vercel record `rec_2ff659226bc51b89fb24aff1`) |

## Operator runbook

All commands from `/home/ari/dev/relay`. Credentials used: `relay-gateway/relay.env` (`VERCEL_API_TOKEN`, `VERCEL_TEAM_ID`), `~/.ssh/id_ed25519_relay_gateway` (pub1 root), `~/.ssh/relay-catalog-signing-ed25519` (relay-master signing), GitLab SSH as `clevertree1`.

### 1. Publish tip updates

pub1 **rejects direct pushes** to `clevos-home` today: the tip `.relay.yaml` has no `git.branchRules`, and the gateway denies commits without a policy. Publish through the forge and let the publisher fast-forward from it:

```bash
git commit ...   # changes under relay-os/tips/clevos-home
SPLIT=$(git subtree split --prefix=relay-os/tips/clevos-home)
git push git@gitlab.com:clevertree/clevos-home.git "$SPLIT":refs/heads/main

ssh -i ~/.ssh/id_ed25519_relay_gateway -o IdentitiesOnly=yes root@pub1.relaygateway.net \
  'sudo -u relay git --git-dir=/opt/relay/data/clevos-home.git fetch origin "refs/heads/*:refs/heads/*" --prune'
```

No gateway restart is needed for tip content. mesh1/mesh2 pull from pub1 on their next catalog sync (they lag until then; public traffic only hits pub1). Check with `curl -sS -X POST http://127.0.0.1:8080/api/sync/mesh/clevos-home` on pub1.

To enable the standard "push pub1 first" flow from [`CATALOG_AGENTS.md`](../../relay-master/docs/CATALOG_AGENTS.md), add a `git.branchRules` block to the tip. Sibling content repos (`fan-edits`, `ff-teaser`) use `default: { requireSigned: false, allowUnsigned: true }`, which lets anyone reaching `git://pub1:9418` push to the park — prefer `requireSigned: true` with an `allowedKeys` entry unless open write is intended.

### 2. Add another park hostname under relaygateway.net

1. Add the host to `domains[]` in `relay-master/catalog/repos/clevos-home.json` (use a clean worktree — the main relay-master checkout often has unrelated local edits), rebuild with `./scripts/build-relay-catalog-json.sh`, signed-commit, then `git push pub1 HEAD:main`, `git push gitlab HEAD:main`, `git push github HEAD:main`.
2. Create the CNAME:

   ```bash
   cd relay-gateway && set -a && . ./relay.env && set +a
   curl -fsS -X POST -H "Authorization: Bearer $VERCEL_API_TOKEN" -H 'Content-Type: application/json' \
     -d '{"name":"NAME","type":"CNAME","value":"fleet.relaygateway.net","ttl":60}' \
     "https://api.vercel.com/v4/domains/relaygateway.net/records?teamId=$VERCEL_TEAM_ID"
   ```

3. Apply the catalog on pub1. The parked-domain map is only rebuilt at gateway startup:

   ```bash
   ssh -i ~/.ssh/id_ed25519_relay_gateway -o IdentitiesOnly=yes root@pub1.relaygateway.net '
     sudo -u relay bash -lc "cd /opt/relay/src/relay-master && git checkout -- .gitmodules && git fetch origin main && git merge --ff-only FETCH_HEAD && RELAY_REPO_PATH=/opt/relay/data ./scripts/sync-relay-catalog.sh"
     systemctl restart relay-gateway
     grep NAME /opt/relay/state/parked-domains.txt'
   ```

   `git checkout -- .gitmodules` discards the node-local `git@` → `https://` URL rewrite, which otherwise makes the startup hook's `merge --ff-only` refuse any catalog commit that touches `.gitmodules`. The startup hook re-applies the rewrite.

4. Smoke: `curl -sS -o /dev/null -w '%{http_code}\n' https://NAME.relaygateway.net/` and open it in a browser (a 200 shell does not prove the hook runs — check the console for `[embed] boot failed`).

### 3. Apex `clevos.app` (live)

**Done:** Linode Domains `3798914` (A `@` → pub1, `www` CNAME); catalog `domains[]` includes `clevos.app` / `www.clevos.app` (`c61f710`); park ACME issued `CN=clevos.app`. Verified `https://clevos.app/` → **200**.

**Optional:** Namecheap NS `ns3`–`ns5.linode.com`; wait for `www.clevos.app` public resolve (Linode CNAME present; recursive may lag). `fleet.json` `health.sslDomains` lists apex + www + canary.

## CleverScript runtime gotchas (hit during the canary)

The browser embed (`relay_runtime_bg.wasm`, served from `relay-web-assets`) differs from desktop/Vercel:

- **`Date.now()` traps the WASM runtime** (`relay-runtime/src/run_state.rs` `now_ms()` uses `std::time::SystemTime`, unimplemented on `wasm32-unknown-unknown` → `RuntimeError: unreachable`). The tip clock now renders only if the host provides `globalThis.clevosClock`. Runtime fix: gate `now_ms()` on `#[cfg(target_arch = "wasm32")]` to `js_sys::Date::now()` (js-sys is already a wasm32 dependency), then rebuild and publish `relay-web-assets`.
- **Missing properties throw** (`Property 'x' not found`), including on `globalThis`. Use the `has()` / `field()` helpers in `get.jsx`.
- **`!!expr` is rejected** by the parser in some positions (`return !!x` → `Unexpected token ... Bang`). Use `if`/ternary.

## Vercel static redeploy (parallel mirror)

```bash
cd /home/ari/dev/relay/relay-os
./scripts/sync-web.sh
cd web && vercel --prod --yes --scope clevertrees-projects
```

## Local

| Service | URL |
|---------|-----|
| Unified home | `http://127.0.0.1:8090/` |
| Notepad | `http://127.0.0.1:8090/notepad/` |
| Finder | `http://127.0.0.1:8090/finder/` |

See [`../scripts/run-clevos-local.sh`](../scripts/run-clevos-local.sh). Launcher override: `RELAY_WEB_URL=https://clevos.relaygateway.net/`.
