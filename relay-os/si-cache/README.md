# SI routine seed (distro)

**Milestone:** M5 — curated demo catalog for offline cold-start HITs.

| Path | Role |
|------|------|
| [`si_routine_seed.json`](si_routine_seed.json) | **Canonical** privacy-redacted 14-row demo seed (OS distribution repo) |
| `tips/clevos-home/si-cache/` | Tip / park copy (synced into `web/si-cache/` by `scripts/sync-web.sh`) |
| Appliance payload | `/opt/clevos/si-cache/si_routine_seed.json` (from `scripts/image/build-payload.sh`) |

Gateway load order (`relay-gateway` `inference_cache`):

1. **`RELAY_SI_SEED_PATH`** if set and readable  
2. Else `$RELAY_INSTALL_ROOT/si-cache/si_routine_seed.json`  
3. Else `/opt/clevos/si-cache/si_routine_seed.json` (and `…/web/si-cache/…`)  
4. Else **embedded** `src/si_routine_seed.json` (compile-time fallback)

All seed entries load as `source: distro`, `privacy: distro`. Durable local/LAN puts overlay the same ids; empty persist still HITs the seed offline.

**Privacy:** public distro / tip seed must not contain home paths, emails, or personal filenames. LAN (`privacy: fleet`) may be richer; `si_cache_put` with `privacy: distro` redacts before store/propagate.

Keep gateway embed in sync when editing this file (copy → `relay-gateway/src/si_routine_seed.json`).

## Git routine seed (Phase 16 / C1 — planned)

Documented catalog (`os.git.status|add|commit|log|diff|stash|branch`): [`../docs/SI_ROUTINE_CACHE.md`](../docs/SI_ROUTINE_CACHE.md) · policy [`../docs/SI_OS_CURATION.md`](../docs/SI_OS_CURATION.md).

**Stub:** extend `si_routine_seed.json` (or add `si_git_routine_seed.json`) when C1 lands; until then do not claim runtime HIT for `os.git.*`. Goal: basic git asks + SI auto-curation work **offline** without an external server by default.
