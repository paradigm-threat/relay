# SI routine seed (distro)

**Milestone:** M5 + Finder/file-history + twofold Console — curated catalog for offline cold-start HITs.

| Path | Role |
|------|------|
| [`si_routine_seed.json`](si_routine_seed.json) | **Canonical** privacy-redacted **24**-row seed (14 demo + 7 `os.git.*` + `os.fs.find` + 2 `os.curation.*`) |
| [`fixtures/`](fixtures/) | Twofold / Finder / Unorganized / tag regression cases |
| `tips/clevos-shell/si-cache/` | Tip / park copy (synced into `web/si-cache/` by `scripts/sync-web.sh`) |
| Appliance payload | `/opt/clevos/si-cache/si_routine_seed.json` (from `scripts/image/build-payload.sh`) |

Gateway load order (`relay-gateway` `inference_cache`):

1. **`RELAY_SI_SEED_PATH`** if set and readable  
2. Else `$RELAY_INSTALL_ROOT/si-cache/si_routine_seed.json`  
3. Else `/opt/clevos/si-cache/si_routine_seed.json` (and `…/web/si-cache/…`)  
4. Else **embedded** `src/si_routine_seed.json` (compile-time fallback)

All seed entries load as `source: distro`, `privacy: distro`. Durable local/LAN puts overlay the same ids; empty persist still HITs the seed offline.

**Privacy:** public distro / tip seed must not contain home paths, emails, or personal filenames. LAN (`privacy: fleet`) may be richer; `si_cache_put` with `privacy: distro` redacts before store/propagate.

Keep gateway embed in sync when editing this file (copy → `relay-gateway/src/si_routine_seed.json`). Canonical OS-repo copy: [`../../../si-cache/`](../../../si-cache/).

## Catalog slices

| Slice | Templates | Docs |
|-------|-----------|------|
| Demo OS | `os.pkg.*`, `os.sys.*`, `os.net.*`, `os.mesh.*`, … | [`../../../docs/SI_ROUTINE_CACHE.md`](../../../docs/SI_ROUTINE_CACHE.md) |
| Git (C1) | `os.git.*` | [`../../../docs/SI_OS_CURATION.md`](../../../docs/SI_OS_CURATION.md) |
| Finder | `os.fs.find` | [`../../../docs/FINDER.md`](../../../docs/FINDER.md) · Console topic `finder` |
| File history | `os.curation.status`, `os.curation.run` | Daily default · `si_curation_*` MCP |

## Twofold Console

Outbox → Cache A topic curation → overlay → Cache B OS plans. Never cache chat logs as HITs. Architecture: [`../../../docs/SI_TWOFOLD_CACHE.md`](../../../docs/SI_TWOFOLD_CACHE.md).
