# Network install outline (clevos)

Bootstrap is HTTP-first. **Production web:** [clevos.app](https://clevos.app).

**Status:** stubs + local tip servers — packages TBD.

## Profiles

| Flag | Name | Needs netinst? | Installs |
|------|------|----------------|----------|
| `--profile=web` | **C — clevos web** (preferred) | No | Home tip / kiosk → clevos.app or local `:8090` |
| `--profile=ide` | B — IDE only | No | Native tip host |
| `--profile=os` | A — Whole OS | Yes | Session + services |
| `--profile=gateway` | Relay **server** | No | Gateway + **IRC mesh defaults** (channel mirrors, SI routine cache — Phase 10) |
| `--profile=android-desktop` | **D — Android desktop/TV** | Device image | Later — Android shell under clevos |
| `--profile=windows-shell` | **W — Windows shell** | No (Win host) | Investigate — Explorer replace / shell layer |

Aliases: `c`→web, `b`→ide, `a`→os, `d`→android-desktop, `w`→windows-shell.

## Intended UX

```bash
curl -fsSL https://<HOST>/clevos/install.sh | bash -s -- --profile=web
# or from checkout:
./scripts/install.sh --profile=web
./scripts/run-clevos-local.sh
```

## Profile A — appliance image + netinst (Phase 9)

One script provisions every Profile A path — prebuilt qcow2/OVA, Ubuntu Server 26.04 netinst, or an existing box:

```bash
# build host
scripts/image/build-payload.sh && scripts/image/publish.sh --serve
# target (fresh Ubuntu Server 26.04 minimal)
curl -fsSL http://<build-host>:8099/clevos-provision.sh | sudo bash -s -- \
  --payload http://<build-host>:8099/clevos-payload.tar.gz --firmware
```

Details, image build, OVA export, minimum hardware: [`IMAGE.md`](IMAGE.md).

## Profile D note

Documented intent only: Android desktop/TV launcher mimicking common shell apps (drawer, settings, tip + Android app loading) under the **clevos** brand / clevos.app family. See [`PROFILE_D_ANDROID.md`](PROFILE_D_ANDROID.md).

## Profile W note

Investigate only: clevos as a **Windows shell layer** (possible `explorer.exe` replace / kiosk / fullscreen Profile C). See [`PROFILE_W_WINDOWS_SHELL.md`](PROFILE_W_WINDOWS_SHELL.md) and Phase **W** in [`../PHASES.md`](../PHASES.md).

## Fleet mesh / IRC (server profiles)

**100% SI focus.** Profiles **gateway** and **os** treat **IRC as a default Relay server feature** so LAN boxes auto-join a fleet mesh (channel mirrors + history, SI routine / inference cache, extensible services). Profile **web** stays lean (UI only). See [`FLEET_MESH.md`](FLEET_MESH.md), [`SI_ROUTINE_CACHE.md`](SI_ROUTINE_CACHE.md), [`SI_OS_MCP.md`](SI_OS_MCP.md), and Phase 10 in [`../PHASES.md`](../PHASES.md).

## Domain

See [`CLEVOS_APP_PARK.md`](CLEVOS_APP_PARK.md).
