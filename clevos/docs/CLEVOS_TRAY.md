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
2. Loads the fleet snapshot: loopback relay-ops `/api/snapshot`, else the **public** chat-host MCP `fleet_snapshot` (no Bearer needed)
3. Optionally cycles Bearer MCP tools (`fleet_drift`, `mesh_log`) when `CLEVOS_MCP_BEARER` is set
4. Writes JSON to `~/.cache/clevos/tray-menu.json`, including `fleet_status` and `fleet_problems`

The native tray **only reads that cache** when you open the menu — no network on click.

## Fleet status icon

The bottom-right dot on the tray icon reflects `fleet_status` from the hook. Fleet does not need to be open.

| Dot | `fleet_status` | Meaning |
|-----|----------------|---------|
| Grey | `offline` | Neither relay-ops nor the chat-host MCP is reachable |
| Green | `ok` | Reachable; all nodes healthy and every service probe passing |
| Red | `error` | Reachable, but a node is down / drifting / index-stale, a service probe failed, or relay-ops reports an error |

Services come from relay-ops `snapshot.services[]`: Ergo IRC, the relay-ops `#relay` client, chat API `/health`, MCP, relay-gateway per node, inbound MX `:25`.

The blue top-right dot is unread mail and is independent of fleet status.

**Notifications:** `notify-send` fires when the tray turns red (critical) or grey, and when it recovers to green. A new state must hold for two consecutive hook refreshes (~40 s) before notifying, and the same state does not re-notify within 30 minutes.

The desktop **Fleet** tile shows the same dot (`assets/clevos-fleet-status.js` sets `<html data-fleet-status>`; apps with `"live_status": "fleet"` render it).

Env: `CLEVOS_TRAY_MENU_HOOK`, `CLEVOS_TRAY_MENU_SECS` (default 20), `CLEVOS_TRAY_HOOK_TIMEOUT_SECS` (default 45), `CLEVOS_MCP_BEARER`, `RELAY_OPS_URL`, `CLEVOS_URL`.

Hardening:

- Hook prefers loopback `RELAY_OPS_URL` snapshot/mail (no Bearer required), then public MCP; Bearer MCP is optional enrichment.
- Atomic cache publish + schema check (refuse empty menus; keep last good cache).
- Hook timeout kills hung `node` refreshes.
- Smoke: [`scripts/smoke-clevos-tray.sh`](../scripts/smoke-clevos-tray.sh)

## Music controls

Hook items with `action` `music_prev` / `music_toggle` / `music_next` / `music_open` dispatch via MPRIS (`playerctl` targeting `clevertree-music`). If the player is not running, the tray starts `clevertree-music` (the Tauri app; it resumes its persisted queue, and a second launch just hands over to a running instance) and retries the command once.

## Quit

Tray **Quit** stops `clevos-tray.service` (does not stop the ops API).
