# Network install outline (clevos)

Bootstrap is HTTP-first. **Production web:** [clevos.app](https://clevos.app).

**Status:** stubs + local tip servers — packages TBD.

## Profiles

| Flag | Name | Needs netinst? | Installs |
|------|------|----------------|----------|
| `--profile=web` | **C — clevos web** (preferred) | No | Fullscreen → clevos.app; Ubuntu: host bridge Device apps — [`PROFILE_C_UBUNTU.md`](PROFILE_C_UBUNTU.md) |
| `--profile=ide` | B — IDE only | No | Native tip host |
| `--profile=os` | A — Whole OS | Yes | Session + services |
| `--profile=gateway` | Relay **server** | No | **Light mesh** by default (IRC edge + git + SI cache); optional **publisher full** — [`PROFILE_GATEWAY.md`](PROFILE_GATEWAY.md) · [`SERVER_PORTS.md`](SERVER_PORTS.md) |
| `--profile=android-desktop` | **D — Android desktop/TV** | Device image | Later — Android shell under clevos |
| `--profile=windows-shell` | **W — Windows shell** | No (Win host) | W3.1 Big Picture fullscreen + tray |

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

**W3.1 shipped:** Edge/Chrome `--app=` + `--start-fullscreen` (default) + `clevos-tray`. Install from dual-forge [`paradigm-threat/clevos`](https://github.com/paradigm-threat/clevos) / [`clevertree/clevos`](https://gitlab.com/clevertree/clevos) or `\\nobiserv.local\Public\Relay\clevos-windows\`. See [`PROFILE_W_WINDOWS_SHELL.md`](PROFILE_W_WINDOWS_SHELL.md) · [`DESKTOP_DISTRIBUTION.md`](DESKTOP_DISTRIBUTION.md).

## Profile gateway note

Server version of clevos/Relay (no kiosk required). **Default role = light mesh node**; promote to **publisher full node** when this host should own Ergo, park TLS, and catalog origin. Production reference: Linode `pub1` / `mesh1` / `mesh2`. Rackspace Spot is retired. Full orientation: [`PROFILE_GATEWAY.md`](PROFILE_GATEWAY.md).

## Fleet mesh / IRC (server profiles)

**100% SI focus.** Profiles **gateway** and **os** treat **IRC as a default Relay server feature** so LAN boxes auto-join a fleet mesh (channel mirrors + history, SI routine / inference cache, extensible services). Profile **web** stays lean (UI only). See [`FLEET_MESH.md`](FLEET_MESH.md), [`SI_ROUTINE_CACHE.md`](SI_ROUTINE_CACHE.md), [`SI_OS_MCP.md`](SI_OS_MCP.md), [`SERVER_PORTS.md`](SERVER_PORTS.md), and Phase 10 in [`../PHASES.md`](../PHASES.md).

## Domain

See [`CLEVOS_APP_PARK.md`](CLEVOS_APP_PARK.md).
