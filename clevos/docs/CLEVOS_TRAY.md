# ClevOS tray (hook-driven menu)

**Replaces** the old Fleet UI StatusNotifier tray (`relay-ops` embedded tray + `ui.html`).

## Install / start

```bash
relay-ops install-clevos-tray   # copies binary, enables clevos-tray.service, sets RELAY_OPS_TRAY=0
systemctl --user status clevos-tray
```

API stays on `relay-ops serve` `:7780` (`GET /` → 410; `/api/*` for MCP).

## Customize the menu

Edit the tip client hook:

[`tips/clevos-home/hooks/client/tray-menu.mjs`](../tips/clevos-home/hooks/client/tray-menu.mjs)

On each background refresh the hook:

1. Refreshes inbox (`mail_list` / ops `/api/mail/list`)
2. Cycles MCP observe tools (`fleet_snapshot`, `fleet_drift`, `mesh_log`, `mesh_repo_status`)
3. Writes JSON to `~/.cache/clevos/tray-menu.json`

The native tray **only reads that cache** when you open the menu — no network on click.

Env: `CLEVOS_TRAY_MENU_HOOK`, `CLEVOS_TRAY_MENU_SECS` (default 20), `CLEVOS_TRAY_HOOK_TIMEOUT_SECS` (default 45), `CLEVOS_MCP_BEARER`, `RELAY_OPS_URL`, `CLEVOS_URL`.

Hardening:

- Hook prefers loopback `RELAY_OPS_URL` snapshot/mail (no Bearer required); MCP is optional enrichment.
- Atomic cache publish + schema check (refuse empty menus; keep last good cache).
- Hook timeout kills hung `node` refreshes.
- Smoke: [`scripts/smoke-clevos-tray.sh`](../scripts/smoke-clevos-tray.sh)

## Music controls

Hook items with `action` `music_prev` / `music_toggle` / `music_next` / `music_open` dispatch via MPRIS (`playerctl` targeting `clevertree-music`). If the player is not running, the tray starts `clevertree-music` (which resumes its persisted queue) and retries the command once.

## Quit

Tray **Quit** stops `clevos-tray.service` (does not stop the ops API).
