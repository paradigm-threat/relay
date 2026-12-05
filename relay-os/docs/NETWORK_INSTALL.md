# Network install outline (clevos)

Bootstrap is HTTP-first. **Production web:** [clevos.app](https://clevos.app).

**Status:** stubs + local tip servers — packages TBD.

## Profiles

| Flag | Name | Needs netinst? | Installs |
|------|------|----------------|----------|
| `--profile=web` | **C — clevos web** (preferred) | No | Home tip / kiosk → clevos.app or local `:8090` |
| `--profile=ide` | B — IDE only | No | Native tip host |
| `--profile=os` | A — Whole OS | Yes | Session + services |
| `--profile=gateway` | Gateway only | No | Local gateway |
| `--profile=android-desktop` | **D — Android desktop/TV** | Device image | Later — Android shell under clevos |

Aliases: `c`→web, `b`→ide, `a`→os, `d`→android-desktop.

## Intended UX

```bash
curl -fsSL https://<HOST>/clevos/install.sh | bash -s -- --profile=web
# or from checkout:
./scripts/install.sh --profile=web
./scripts/run-clevos-local.sh
```

## Profile D note

Documented intent only: Android desktop/TV launcher mimicking common shell apps (drawer, settings, tip + Android app loading) under the **clevos** brand / clevos.app family. See [`PROFILE_D_ANDROID.md`](PROFILE_D_ANDROID.md).

## Domain

See [`CLEVOS_APP_PARK.md`](CLEVOS_APP_PARK.md).
