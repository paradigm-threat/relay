# Finder (clevos)

**Status:** Passes **A** + **B** landed · Phase **15**  
**Related:** [`FINDER_SEARCH.md`](FINDER_SEARCH.md) · [`NATIVE_COMPONENTS.md`](NATIVE_COMPONENTS.md) · [`SHELL_HOOK.md`](SHELL_HOOK.md) · [`GIT_DESKTOP.md`](GIT_DESKTOP.md) · [`IPFS.md`](IPFS.md) · [`SI_OS_CURATION.md`](SI_OS_CURATION.md) · [`../PHASES.md`](../PHASES.md)

## North star

Finder is the **real filesystem surface** for clevos — not a bolted-on web toy. It browses local trees, GitFS mounts, LAN peers, and IPFS-hosted content with the same open / associate / search habits users expect from a desktop file manager. CleverScript owns chrome; native (or WASM CE) owns heavy lists and indexing.

| Goal | Meaning |
|------|---------|
| **Native feel** | Places, path bar, selection, open-with, keyboard — OS-like, not a gallery mock |
| **Real FS** | Working trees + GitFS + (later) peer / IPFS roots as first-class places |
| **Search that works** | Local index → history/tombstones → network/IPFS — see [`FINDER_SEARCH.md`](FINDER_SEARCH.md) |
| **SI-aware** | SI can ask “find X” / open files via MCP (`os_fs_find`, `os_fs_*`); Console topic **Finder** (`finder`, id 7) via twofold Cache A/B ([`SI_TWOFOLD_CACHE.md`](SI_TWOFOLD_CACHE.md) · seed `os.fs.find`). Finder stays the visual surface. SI **file-history curation** (daily commits, IPFS pointers): [`SI_OS_CURATION.md`](SI_OS_CURATION.md) · Console topic **File history** |

## Hybrid architecture (today)

| Piece | Owner | Location |
|-------|--------|----------|
| Window chrome, sidebar, path bar, footer | Static / tip shell | [`../web/finder/`](../web/finder/) · tip `finder/` |
| Virtualized rows | `<clevos-finder-list>` CE | [`../web/assets/clevos-finder-list-element.js`](../web/assets/clevos-finder-list-element.js) |
| MIME / open-with / click mode | `clevos-associations.js` (skeleton) | tip + `web/assets/` |
| Places (Desktop, GitFS, IPFS pins stub) | Finder page + Settings IPFS | GitFS when mounted; else working tree |
| Git / IPFS badges | Row props from git status / `.ipfs.json` (SI curation C4: binaries → IPFS pointers, badge `ipfs`) | Phase 13 + 16 C4 |

```mermaid
flowchart TB
  chrome[CS_or_static_chrome]
  list[clevos_finder_list_CE]
  assoc[clevos_associations]
  index[Search_index_Pass_Bplus]
  fs[Local_FS_GitFS]
  net[LAN_IPFS_Pass_D]
  chrome --> list
  list --> assoc
  chrome --> index
  index --> fs
  index --> net
  list --> fs
```

**Do not fight Pass A code.** Context menus, click mode (`clevos.finder.clickMode`), MIME defaults, and Open with… live in the associations / Finder / Settings / list CE paths (`feat(finder)` open UX). New search work should **call into** those hooks, not reimplement open paths.

## Pass A — menus, associations, click mode (landed)

Skeleton contract (already documented in [`NATIVE_COMPONENTS.md`](NATIVE_COMPONENTS.md)):

| Pref / API | Role |
|------------|------|
| `clevos.finder.clickMode` | `single` \| `double` (coarse pointer → single default) |
| `clevos.assoc.defaults` / `handlers` | MIME → app id; Open with… + “always” |
| Builtin handlers | Notepad (`text/plain` + `text/markdown`, `.txt`/`.md`/`.markdown`/…); SI Preview stub |
| Open hook | WM `/notepad/?ticket=` + `sessionStorage`, or `postMessage` `{ type: 'clevos:open-file', … }` |
| Markdown | Shared `clevos-markdown.js` + Notepad dual-mode — [`MARKDOWN.md`](MARKDOWN.md) |
| Context menu | Open, Open with…, Get info (stub), … |

Settings → **Finder** radios sync via `clevos:finder-prefs`. List CE exposes `setClickMode`.

## Places model

| Place | Source today | Target |
|-------|--------------|--------|
| Home / Desktop | Working tree / `$CLEVOS_DESKTOP` | Same + git badges |
| GitFS | `/mnt/gitfs` or `~/clevos-gitfs/…` when mounted | Always offer when `clevos-gitfs` up |
| Shell tip / overlay | tip path + `~/.clevos/shell/` | Read via GitFS HEAD when available |
| IPFS | Pointer files + gateway URL | **Hosted list API** + browse roots ([`FINDER_SEARCH.md`](FINDER_SEARCH.md) Pass D) |
| LAN peers | — | Mesh-announced share roots / peer FS (Pass D) |

## Phased build (summary)

Full search/index plan: [`FINDER_SEARCH.md`](FINDER_SEARCH.md). Phase checklist: [`../PHASES.md`](../PHASES.md) Phase **15**.

| Pass | Focus | Depends |
|------|-------|---------|
| **A** | Context menus, click mode, MIME / Open with… | Landed (do not regress) |
| **B** | Local search + on-device index | **Landed** — `clevos-finder-index.js` + search box; opens via Pass A |
| **C** | Search history + deleted / tombstones | Pass B index schema |
| **D** | Network auto-search; IPFS hosted-list API + browse | Phase 13 IPFS; Pass B query UI |
| **E** | Deeper native FS (host list APIs, FUSE places, OS file dialogs) | Passes B–D; GitFS / native host |

## Non-goals (near term)

- Replacing the host DE file manager on Profile A session chrome (Finder is the **clevos** surface).
- Full MUNIN / Spotlight parity on day one — ship useful local search first.
- Writing binary blobs into git (IPFS pointers only — [`IPFS.md`](IPFS.md) · SI policy [`SI_OS_CURATION.md`](SI_OS_CURATION.md)).

## Park / Profile C

Parked shell loads Finder as a WM iframe (`/finder/`). Tip republish required for park to pick up Pass A+ — [`CLEVOS_APP_PARK.md`](CLEVOS_APP_PARK.md).
