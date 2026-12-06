# Finder search & filesystem index

**Status:** Pass **B** landed (Profile C index + search UI) · Passes C–E planned · Phase **15**  
**Related:** [`FINDER.md`](FINDER.md) · [`IPFS.md`](IPFS.md) · [`GIT_DESKTOP.md`](GIT_DESKTOP.md) · [`FLEET_MESH.md`](FLEET_MESH.md) · [`NATIVE_COMPONENTS.md`](NATIVE_COMPONENTS.md) · [`../PHASES.md`](../PHASES.md)

## Goals

1. **Search that works** — fast name/path/content-light queries over an on-device index (not linear `find` on every keystroke).
2. **History including deleted** — tombstones / historical index so “where did that file go?” still answers.
3. **Auto-search network** — LAN/mesh shares and **IPFS** when reachable, without a separate “network toy” app.
4. **IPFS as a file server** — if `ipfs://` cannot be browsed like a FS yet, the OS/server exposes a **list currently hosted** API so Finder can treat pins as a place.
5. **Real filesystem** — index and browse map to native paths / mounts; open goes through Pass A associations ([`FINDER.md`](FINDER.md)).
6. **Continue building Finder** — search lands in upcoming passes; menus/assoc (Pass A) stay the open path.

## Architecture overview

```mermaid
flowchart LR
  ui[Finder_search_UI]
  q[Query_router]
  local[Local_index]
  hist[History_tombstones]
  lan[LAN_mesh_roots]
  ipfs[IPFS_hosted_list]
  ui --> q
  q --> local
  q --> hist
  q --> lan
  q --> ipfs
  local --> fs[(Working_tree_GitFS)]
  hist --> store[(Index_DB)]
  lan --> peers[Fleet_peers]
  ipfs --> kubo[Kubo_API_gateway]
```

| Layer | Responsibility |
|-------|----------------|
| **Search UI** | Path bar / search box in Finder chrome; results reuse `<clevos-finder-list>` |
| **Query router** | Fan-out local → history → network scopes; merge + rank; cancel stale queries |
| **Local index** | Incremental crawl of Desktop, home places, GitFS mount roots, tip/overlay |
| **History / tombstones** | Soft-delete records + last-known metadata; optional content snippet/hash |
| **LAN / mesh** | Discover peer export roots (later); query peer index HTTP or IRC announce |
| **IPFS hosted list** | OS/gateway API: pins + metadata; Finder place “IPFS hosted” |

Open selected hit → **Pass A** `clevosAssoc` / context menu (do not duplicate open logic).

---

## Pass B — Local search + index

### Index store

| Choice | Notes |
|--------|-------|
| Default path | `~/.local/share/clevos/finder-index/` (or `$CLEVOS_INDEX`) |
| Format | SQLite (or equivalent) — one DB, WAL; lean on old laptops |
| Tables (sketch) | `files(path, name, mime, size, mtime, inode, cid?, git_status?)`; `fts_name` / optional `fts_content`; `roots(id, path, kind)`; `meta(key, value)` schema version |

### Crawler

- Roots: Desktop / `$CLEVOS_DESKTOP`, user places, GitFS mount when present, shell overlay (read-only index of tip optional).
- Events: inotify/FSEvents-style where available; periodic reconcile for Profile C browser (poll or host bridge).
- Respect tip/repo rules: do not index raw binaries as content — prefer `.ipfs.json` pointer metadata ([`IPFS.md`](IPFS.md)).
- Budget: cooperative / background; yield under lean budgets ([`LEAN_BUDGETS.md`](LEAN_BUDGETS.md) · [`PERFORMANCE.md`](PERFORMANCE.md)).

### Query

- Prefix / substring on name + path; optional MIME filter.
- Content search: opt-in, text MIME only, size-capped.
- UI: results as Finder rows (same CE); Enter / double-click / Open with… via associations.

### Host bridge (Profile C)

Browser cannot crawl arbitrary FS. Paths:

1. **Desktop / tip-host** exposes `clevosHost.fs` / index RPC (preferred for real FS).
2. Profile C static: index “virtual” demo places + any OPFS / File System Access picks until host bridge exists (Pass E).

---

## Pass C — History & deleted (tombstones)

| Concept | Behavior |
|---------|----------|
| **Tombstone** | On delete/move-out-of-root: keep `path`, `name`, `mtime`, `size`, `mime`, `cid`/`content_hash`, `deleted_at`, `last_root` |
| **Search history** | Recent queries + recent open hits (localStorage OK for UI; durable in index DB) |
| **Recover UX** | “Show deleted” toggle; open → if CID known, IPFS/gateway; if git history, GitFS/ref hint; else “gone” with last path |
| **Retention** | Settings: days / max tombstones; SI may surface “find deleted …” via MCP later |

Git-aware: desktop is a git repo ([`GIT_DESKTOP.md`](GIT_DESKTOP.md)) — tombstones complement git history; they answer “what Finder knew,” not replace `git log`.

---

## Pass D — Network + IPFS list / browse

### Auto-search network

When fleet mesh / LAN is up ([`FLEET_MESH.md`](FLEET_MESH.md)):

- Discover peers that advertise **Finder share** or index HTTP.
- Query router includes `scope=lan` results (name/path first; no forced full-content crawl).
- Fail soft: offline peers omit; never block local results.

### IPFS: browse vs list API

Today: Kubo gateway resolves CIDs; pointers live as `.ipfs.json` ([`IPFS.md`](IPFS.md)). Directory browse like a FS may lag.

**OS / gateway capability — list currently hosted:**

```http
GET /api/ipfs/hosted
```

Sketch response:

```json
{
  "peer": "12D3…",
  "gateway": "http://127.0.0.1:8080",
  "items": [
    {
      "cid": "bafy…",
      "name": "clip.mp4",
      "size": 1234567,
      "mime": "video/mp4",
      "pinned": true,
      "ipfs": "ipfs://bafy…"
    }
  ]
}
```

| Consumer | Use |
|----------|-----|
| Finder place **IPFS hosted** | Rows from API; open via gateway / association |
| Search router | Include hosted names/CIDs in network scope |
| SI MCP | Optional `os_ipfs_hosted_list` later |

Implement on appliance/gateway next to Kubo (Phase 9/13 stack), not inside CleverScript. Env: reuse `RELAY_IPFS_GATEWAY` / desktop IPFS settings.

If/when IPFS FS mount or recursive path listing lands, Finder places switch from list API → mount root without changing open/search UX.

---

## Pass E — Deeper native FS

| Item | Intent |
|------|--------|
| Host list / stat / watch APIs | One contract for desktop tip-host + appliance |
| Finder as default file picker | Notepad / Chat attach via Finder open hook |
| Native list CE → true native binary | Same hybrid rule as Notepad ([`NATIVE_COMPONENTS.md`](NATIVE_COMPONENTS.md)) |
| FUSE places | GitFS today; optional IPFS-FS / peer FS later |
| OS integration | `.desktop` / MIME for Profile A; still one association store |

---

## Pass A coordination (do not regress)

Pass A (menus / click mode / MIME) owns **opening** files. Search passes only:

- Produce rows `{ name, path, kind, mime, cid?, … }`
- Call `clevosAssoc.openWithHandler` / context menu actions

See [`FINDER.md`](FINDER.md) · `clevos-associations.js` · Settings Finder click radios.

---

## Phased checklist (living)

| Pass | Deliverable | Exit (lightweight) |
|------|-------------|--------------------|
| **A** | Context menus, click mode, MIME / Open with… | **Done** — open text → Notepad; Settings click mode sticks |
| **B** | Local index + Finder search box | **Done** — IndexedDB/`clevos-finder-index.js` + search box; demo places; open via Pass A |
| **C** | Tombstones + “show deleted” | Deleted name still searchable; retention setting |
| **D** | `/api/ipfs/hosted` + LAN scope stub | Finder IPFS place lists pins; search can include them |
| **E** | Host FS bridge + deeper native | Profile C/B same open path against real paths |

Track in [`../PHASES.md`](../PHASES.md) Phase **15**.

## Related SI

MCP ships `os_fs_find` + related `os_fs_*` ([`SI_OS_MCP.md`](SI_OS_MCP.md)); seed template `os.fs.find` HITs offline. Console **Finder** topic curates “find/search” asks ([`SI_TWOFOLD_CACHE.md`](SI_TWOFOLD_CACHE.md)). Long-term: SI “find file” → same index/query router the Finder UI uses (one truth).
