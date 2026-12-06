# SI routine seed (canonical)

Canonical privacy-redacted catalog for offline SI routine HITs. Tip/`web` copies and the gateway embed must stay in sync.

| Artifact | Count / role |
|----------|----------------|
| [`si_routine_seed.json`](si_routine_seed.json) | **24** routines — demo OS + git + Finder + file-history curation |
| [`fixtures/`](fixtures/) | Regression contracts (Cache A/B, Unorganized, tags, Finder/history) |

**After seed edits:** copy this file to `relay-gateway/src/si_routine_seed.json` before release. GitHub job `si-cache / seed parity` checks tip/`web`/canonical hashes; gateway `scripts/check-si-seed-parity.sh` compares the embed when the sibling `relay-os` tree is present (`RELAY_OS_SI_SEED` overrides the path).

Local match-CI:

```bash
# from relay-os
python3 -c 'import hashlib,json; from pathlib import Path
p=Path("si-cache/si_routine_seed.json"); d=json.loads(p.read_text())
assert len(d["routines"])==24
print(hashlib.sha256(p.read_bytes()).hexdigest())'
node si-cache/fixtures/run-tag-autotag.mjs
```

Docs: [`../docs/SI_ROUTINE_CACHE.md`](../docs/SI_ROUTINE_CACHE.md) · [`../docs/SI_TWOFOLD_CACHE.md`](../docs/SI_TWOFOLD_CACHE.md) · [`../docs/SI_OS_CURATION.md`](../docs/SI_OS_CURATION.md) · mirror notes [`../web/si-cache/README.md`](../web/si-cache/README.md).
