# SI OS MCP (manage-my-OS tool surface)

**Status:** **M6** + **twofold console** + Phase **16 C1/C2-MCP** in `relay-gateway` — durable SI store + LAN + **24**-row distro seed + backends on miss + outbox/overlay/jobs + **daily** file-history curation tools; MCP remains sole agent/user contract; destructive tools need `confirm: true` (simulated by default; host via `RELAY_OS_MCP_REAL_EXEC=1`).  
**Product language:** **SI** (system intelligence), never “AI” in clevos / Relay product copy.  
**Scope now:** Manage-this-OS routines + track every Console ask (non-OS → Unorganized). Console will eventually cover more; **cache OS action plans only** this phase.  
**Related:** [`SI_ROUTINE_CACHE.md`](SI_ROUTINE_CACHE.md) · [`SI_TWOFOLD_CACHE.md`](SI_TWOFOLD_CACHE.md) · [`SI_OS_CURATION.md`](SI_OS_CURATION.md) · [`SI_CACHE_STORAGE.md`](SI_CACHE_STORAGE.md) · [`FLEET_MESH.md`](FLEET_MESH.md) · [`SI_ONBOARD_STOPGAP.md`](SI_ONBOARD_STOPGAP.md) · [`CHAT.md`](CHAT.md) · Phase **10** / **16** in [`../PHASES.md`](../PHASES.md) · `relay-gateway/docs/CLEVOS_OS_MCP.md`

---

## Contract: one tool surface for agent and user

The local **onboard SI agent** may only act on the OS through **MCP tools**. There is **no parallel private wiring** (no hidden host APIs the agent can call that a human cannot).

| Actor | Access |
|-------|--------|
| Onboard SI agent | `tools/list` + `tools/call` on the OS MCP endpoint |
| User (console / Cursor / ops client) | **Same** endpoint, **same** tool names, args, confirms, and audit trail |

Cache HIT/MISS returns a **plan** that names these MCP tools. Execution always goes through MCP — whether the actor is the agent or the user clicking confirm.

**LAN / onboard stopgap:** an admin-hosted onboard agent (e.g. Grokbot) may call **another peer’s** MCP over the trusted LAN, but **only** this endpoint — never IRC-encoded shell or SSH. All CLI side-effects run **on that peer**, inside its gateway. Authorization = admin IRC presence. Contract: [`SI_ONBOARD_STOPGAP.md`](SI_ONBOARD_STOPGAP.md).

### Console ↔ MCP

The **console** (Chat / SI surface — [`CHAT.md`](CHAT.md)) accepts **both** command-line style input and plain spoken natural language. Flow: sanitize outbox delta → **`si_curate_topics` (Cache A)** → annotation overlay → **`si_classify` / `si_job_plan` (Cache B)** → MCP tools. The console is **non-blocking**; SI panel Approve/Cancel binds `confirm: true` (not chat “yes”). Product language: **SI**, never “AI.” Details: [`SI_TWOFOLD_CACHE.md`](SI_TWOFOLD_CACHE.md).

---

## Endpoint (**finalized** — M1)

Local gateway / appliance hosts a dedicated Streamable HTTP MCP server (same JSON-RPC shape as per-repo Relay MCP):

| Method | Path | Purpose |
|--------|------|---------|
| `GET` | `/api/mcp/clevos-os?health=1` | Health (`mcpEnabled`, `toolCount`, `cacheArmed`, `seedCount`) |
| `POST` | `/api/mcp/clevos-os` | JSON-RPC: `initialize`, `tools/list`, `tools/call`, `ping` |
| `DELETE` | `/api/mcp/clevos-os` | Stateless session teardown (HTTP 204) |

**Implementation:** `relay-gateway` — `src/handlers/mcp_os.rs` + seed load (`RELAY_SI_SEED_PATH` → install-root / `/opt/clevos/si-cache/si_routine_seed.json` → embed `src/si_routine_seed.json`). Canonical catalog: `clevos/si-cache/si_routine_seed.json`. Smoke: `node scripts/validate-clevos-os-mcp.mjs`.

**v0 binding:** kiosk/console defaults stay loopback (`http://127.0.0.1:8088`). **Appliance image:** `relay-gateway.service` binds **`0.0.0.0:8088`** so LAN/host-only peers can reach `/api/si-cache` and `/api/mcp/clevos-os` (exposes SI/MCP on every NIC — **trusted host-only / lab LAN only**; firewall allowlist recommended — see [`FLEET_MESH.md`](FLEET_MESH.md) § LAN bind exposure). Drop-in `RELAY_BIND=127.0.0.1:8088` for loopback-only. Auth: session token / local peer trust (**proposed** for later — M1 is open like other local MCP demos). **Confirm-on-destructive** remains enforced in MCP (`confirm: true`); cache HIT never silent-executes.

Reuse gateway ideas from `POST /api/mcp/:repo` (`tools/list` schemas, `isError` tool results, `readOnlyHint`). OS tools that mutate state set `readOnlyHint: false` and may require `confirm: true`. Destructive tools without confirm return `confirm_required` / `executed: false`. With `confirm: true` they **execute** (M2: simulated by default; set `RELAY_OS_MCP_REAL_EXEC=1` for host shutdown/apt/nmcli). Cache HIT never silent-executes.

---

## Confirm policy

| Class | Examples | Rule (**proposed**) |
|-------|----------|---------------------|
| Read-only | status, list apps, cache lookup | No confirm |
| Mild mutate | open Settings, enter receiver mode | Confirm once per call unless Settings “trusted routines” later |
| Destructive | shutdown, restart, pkg install/remove, disk wipe | **Always** require `confirm: true` — **even on cache HIT** |

On HIT, the cache returns a **templatized plan**; it does **not** auto-execute destructive tools.

---

## Tool catalog (v0 demo)

### Cache / classify (SI spine)

| Tool | Args | Returns | Side-effects | Confirm |
|------|------|---------|--------------|---------|
| `si_classify` | `ask: string` (CLI-style **or** natural language) | `{ template_id, slots, confidence }` or `{ kind: "non_os" }` | None | No |
| `si_cache_lookup` | `template_id: string`, `slots?: object`, `schema_version?: string` | `{ status: "HIT"\|"MISS", source?: "local"\|"lan"\|"distro"\|"backend", plan?: ToolPlan }` — MISS may call built-in backends then put | None (put is side-effect of backend fill) | No |
| `si_cache_put` | `template_id`, `slots_schema`, `plan`, `privacy: "local"\|"fleet"\|"distro"` | `{ stored: true, key }` | Writes local (and later LAN/distro) cache | Yes if `privacy != "local"` |
| `si_cache_stats` | — | counts, last HIT/MISS, armed flag | None | No |
| `si_mesh_history` | `ask?: string`, `limit?: number` | Recent fleet IRC mesh events (`source: mesh`); prefer before remote Chat backends | None | No |
| `si_outbox_append` | `lines: {msg_ref,text,nick?,ts?}[]` | Queue IRC lines for sanitized delta ship | Writes outbox | No |
| `si_outbox_delta` | — | Sanitized delta since last ack | None | No |
| `si_outbox_ack` | `through_msg_ref` | Advance outbox cursor | Writes cursor | No |
| `si_curate_topics` | `lines?`, `use_cache?` | **Cache A** batch assignment `msg_ref→topic_id` (HIT/MISS); applies overlay | Overlay + jobs | No |
| `si_overlay_get` | `msg_ref?` | Annotation overlay (no PRIVMSG rewrite) | None | No |
| `si_jobs_list` | `topic_id?` | Jobs + topic statuses for live panel | None | No |
| `si_job_plan` | `job_id`, `ask` | **Cache B** OS plan or decline non-OS → unresolved | Job update | No |
| `si_job_approve` | `job_id`, `confirm: true` | UI Approve (not chat “yes”) | Job → done | **Yes** |
| `si_job_cancel` | `job_id` | Cancel job | Job cancelled | No |
| `si_topic_reassign` | propose fields **or** `confirm: true` | Topic switch plan; apply only with confirm | Overlay on authorize | **Yes** to apply |
| `si_panel_snapshot` | — | Topics, pending jobs, outbox/overlay stats | None | No |

**ToolPlan (**proposed**):** ordered steps `{ tool, args, confirm_required }[]` plus a short human `summary` with `{{slot}}` placeholders already filled for display.

**Twofold cache:** [`SI_TWOFOLD_CACHE.md`](SI_TWOFOLD_CACHE.md) — Cache A = topic curation plans; Cache B = OS ToolPlans. Never cache chat logs as HITs. Unorganized topic id **6**.

### System power & session

| Tool | Args | Returns | Side-effects | Confirm |
|------|------|---------|--------------|---------|
| `os_sys_status` | — | uptime, load, mem, disk summary | None | No |
| `os_sys_shutdown` | `confirm: true`, `delay_sec?: number` | `{ scheduled: true }` | Powers off | **Yes** |
| `os_sys_restart` | `confirm: true`, `delay_sec?: number` | `{ scheduled: true }` | Reboots | **Yes** |
| `os_settings_open` | `panel?: string` | `{ opened: true, panel }` | Opens Settings (or stub URL) | No (mild) |

### Packages / apps

| Tool | Args | Returns | Side-effects | Confirm |
|------|------|---------|--------------|---------|
| `os_apps_list` | `query?: string` | installed / catalog apps (demo stub OK) | None | No |
| `os_pkg_install` | `package: string`, `confirm: true` | `{ queued\|installed, package }` | Installs package | **Yes** |
| `os_pkg_update` | `package?: string`, `confirm: true` | `{ queued\|updated }` | Updates one or all | **Yes** |
| `os_pkg_remove` | `package: string`, `confirm: true` | `{ removed }` | Removes package | **Yes** |

### Network stubs (demo)

| Tool | Args | Returns | Side-effects | Confirm |
|------|------|---------|--------------|---------|
| `os_net_status` | — | iface up/down, IP summary | None | No |
| `os_wifi_list` | — | SSIDs (**stub** list OK in v0) | None | No |
| `os_wifi_connect` | `ssid: string`, `confirm: true` | `{ connected\|stubbed }` | Connect attempt | **Yes** |
| `os_net_port_owner` | `port: string\|number` | `{ stub, port, owner? }` | None (stub) | No |

### Filesystem (M6 stubs + Finder)

| Tool | Args | Returns | Side-effects | Confirm |
|------|------|---------|--------------|---------|
| `os_fs_find` | `query: string` | stub matches (Finder topic) | None | No |
| `os_fs_delete` | `path: string`, `confirm: true` | `{ deleted }` | Deletes path | **Yes** |
| `os_fs_move` | `src`, `dst`, `confirm: true` | `{ moved }` | Moves/renames | **Yes** |

### Git (Phase 16 / C1 — **stubs landed**; seed catalog in [`SI_ROUTINE_CACHE.md`](SI_ROUTINE_CACHE.md))

Cached templates for basic git ops + SI auto-curation. Default path is **offline / local** (distro seed HIT) — external LLM backends optional ([`SI_OS_CURATION.md`](SI_OS_CURATION.md)).

| Tool | Args | Returns | Side-effects | Confirm |
|------|------|---------|--------------|---------|
| `os_git_status` | `path?: string` | porcelain-ish summary (branch, dirty paths) | None | No |
| `os_git_add` | `paths: string[]`, `confirm?: true` | `{ staged }` | Stages paths (allowlist enforced) | Mild |
| `os_git_commit` | `message: string`, `path?: string`, `confirm?: true` | `{ committed, sha? }` | Creates commit (text/pointers only) | Mild |
| `os_git_log` | `limit?: number`, `path?: string` | recent commits | None | No |
| `os_git_diff` | `path?: string`, `staged?: boolean` | diff summary | None | No |
| `os_git_stash` | `action: "push"\|"pop"\|"list"`, `confirm?: true` | stash result | Mutates stash (push/pop) | Mild for push/pop |
| `os_git_branch_list` | — | branch names + current | None | No |
| `os_git_branch_create` | `name: string`, `confirm?: true` | `{ created }` | Creates branch | Mild |
| `os_git_branch_checkout` | `name: string`, `confirm?: true` | `{ checked_out }` | Switches branch | Mild |

### File-history curation (Phase 16 / C2 MCP + C3 shell-overlay — **landed**; Settings UI + schedule daemon open)

| Tool | Args | Returns | Side-effects | Confirm |
|------|------|---------|--------------|---------|
| `si_curation_get_rules` | — | Rules (default **`cadence: daily`**, reasoned messages, path allow/deny) | None | No |
| `si_curation_put_rules` | `rules`, `confirm: true` | Persisted rules | Writes console state | **Yes** |
| `si_curation_run_once` | `message?`, `confirm: true` | Simulated daily batch cycle + panel job | Job/overlay update | **Yes** |

Policy: [`SI_OS_CURATION.md`](SI_OS_CURATION.md). Binary content uses IPFS pointers, not git blobs ([`IPFS.md`](IPFS.md)). Real git still via `os_git_*` (+ `RELAY_OS_MCP_REAL_EXEC` when host exec is enabled).

### Fleet / receiver

| Tool | Args | Returns | Side-effects | Confirm |
|------|------|---------|--------------|---------|
| `os_mesh_status` | — | IRC/mesh connected?, peers, cache armed | None | No |
| `os_receiver_enter` | `confirm?: true` | `{ mode: "receiver" }` | Enters **receiver mode** (accept fleet share / cast / sync — **proposed** product meaning) | Mild yes |
| `os_receiver_leave` | — | `{ mode: "normal" }` | Leaves receiver mode | No |

**Receiver mode (**proposed**):** appliance listens as a fleet **receiver** (inbound share/cast/sync) without becoming a full chat host. Distinct from Profile D Android HOME (untouched).

---

## Demo ask → template → MCP plan

| Example user ask | `template_id` | Slots | Plan tools |
|------------------|---------------|-------|------------|
| “Install Firefox” | `os.pkg.install` | `package=firefox` | `os_pkg_install` |
| “Shut down” | `os.sys.shutdown` | — | `os_sys_shutdown` |
| “Go into receiver mode” | `os.mesh.receiver_enter` | — | `os_receiver_enter` |
| “Restart the computer” | `os.sys.restart` | — | `os_sys_restart` |
| “Update the system” | `os.pkg.update` | `package=*` | `os_pkg_update` |
| “Open Settings” | `os.settings.open` | `panel?` | `os_settings_open` |
| “What apps do I have?” | `os.apps.list` | `query?` | `os_apps_list` |
| “Connect to Wi‑Fi HomeNet” | `os.net.wifi_connect` | `ssid=HomeNet` | `os_wifi_list` → `os_wifi_connect` |
| “Disk / status?” | `os.sys.status` | — | `os_sys_status` |
| “Are we on the mesh?” | `os.mesh.status` | — | `os_mesh_status` |
| “Git status” | `os.git.status` | `path?` | `os_git_status` |
| “Commit these changes” | `os.git.commit` | `message?` | `os_git_status` → `os_git_add`? → `os_git_commit` |
| “Show recent commits” | `os.git.log` | `limit?` | `os_git_log` |
| “Diff what’s changed” | `os.git.diff` | `path?` | `os_git_diff` |
| “Stash my work” | `os.git.stash` | `action=push` | `os_git_stash` |
| “Switch to main” | `os.git.branch` | `action=checkout`, `name=main` | `os_git_branch_checkout` |

Full demo list + milestones: [`SI_ROUTINE_CACHE.md`](SI_ROUTINE_CACHE.md). Curation policy: [`SI_OS_CURATION.md`](SI_OS_CURATION.md).

---

## Non-goals (this surface)

- General knowledge / coding / web-search tools (stay on Chat backends / optional external LLM backends later)
- Private agent-only host sockets (incl. hidden auto-commit daemons outside MCP)
- Flipping Profile **D** `HOME=yes` / shell transition gate
- Replacing per-repo Relay MCP (`/api/mcp/:repo`) — OS MCP is a **sibling** endpoint for appliance control
- Silent git history rewrites (reset --hard / force push) without confirm

---

## Cross-links

- Cache architecture + build milestones: [`SI_ROUTINE_CACHE.md`](SI_ROUTINE_CACHE.md)
- SI OS curation (git history + offline-first): [`SI_OS_CURATION.md`](SI_OS_CURATION.md)
- Fleet mesh: [`FLEET_MESH.md`](FLEET_MESH.md)
- Chat consumer: [`CHAT.md`](CHAT.md)
- Git desktop / IPFS: [`GIT_DESKTOP.md`](GIT_DESKTOP.md) · [`IPFS.md`](IPFS.md)
- Gateway Streamable HTTP MCP: `relay-gateway/docs/RELAY_MCP.md`
- Enable stub: `RELAY_INFERENCE_CACHE=1` (alias **`RELAY_SI_CACHE`** proposed)
