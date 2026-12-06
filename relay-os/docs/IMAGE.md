# clevos appliance image (Phase 9)

**Status:** image build + OVA export + netinst/existing-box provisioning share one script. See Phase 9 in [`../PHASES.md`](../PHASES.md).

**Still open (2026-12-05):** real Ubuntu Server netinst guest smoke; old-laptop `--firmware` bare-metal run; optional PXE. KVM qcow2 + VirtualBox OVA kiosk path already green. `--firmware` path is wired (`linux-generic` resolves in archive); no spare laptop / server ISO attached this session.

**VirtualBox host-only smoke (2026-12-05):** `clevos-appliance` boots to kiosk with `nic2=hostonly` (`vboxnet0`, host `192.168.56.1/24`). Guest lease **`192.168.56.103`** (earlier `.101`/`.102` under dual dhcpcd/netplan). **Worked:** ping; SI/MCP on `:8088`; **PUT on guest → host MCP `HIT` `source=lan`** (`RELAY_SI_CACHE_PEERS`); `validate-clevos-os-mcp.mjs` PASS on host-only; Ergo TLS `:6697` (prior); serial UART getty (`clevos`/`clevos`). **Still blocked:** NAT SSH `:2223` hang; host-only SSH pubkey for current lease; guestproperty IPs empty. **This image:** M4–M6 gateway + twofold Console state + **24**-row `/opt/clevos/si-cache` seed (git + Finder + curation) + `RELAY_BIND=0.0.0.0:8088` (SI/MCP on LAN — trusted host-only / firewall; see [`FLEET_MESH.md`](FLEET_MESH.md) · [`SI_TWOFOLD_CACHE.md`](SI_TWOFOLD_CACHE.md)) + `99-clevos-dhcp.yaml` for VB `en*` NICs.

**VirtualBox SSH blocker (2026-12-05):** imported `clevos-appliance` NAT `127.0.0.1:2223→22` never completes SSH banner exchange (TCP connects, then hangs). Prefer **host-only SSH** (`ssh clevos@192.168.56.x`) or KVM `run-appliance.sh` (`ssh -p 2222`) + QMP. Prior KVM guest already recorded GitFS + mesh OK in the run table below.

One root script, [`scripts/image/clevos-provision.sh`](../scripts/image/clevos-provision.sh), turns a **stock Ubuntu 26.04** system into the lean clevos appliance (Profile A). Every install path runs the same script:

| Path | How | Use when |
|------|-----|----------|
| **Image** (qcow2) | `build-appliance.sh` → cloud image + cloud-init seed → QEMU/KVM runs provision `--seal` | KVM / virt-manager guests, cloning |
| **OVA** | `export-ova.sh` → VirtualBox appliance | Another PC (Windows/macOS/Linux) with VirtualBox |
| **Netinst / server ISO** | install Ubuntu Server 26.04 (minimal), then `curl …/clevos-provision.sh \| sudo bash -s -- --payload …` | Old laptop / bare metal; first-class, not ISO-only |
| **Existing Ubuntu 26.04** | same one-liner | Re-purpose a box without reinstall |

## What the appliance is

| Piece | Default |
|-------|---------|
| Base | Ubuntu 26.04 LTS minimal (same glibc as the build host → host-built Relay binaries run as-is) |
| Session | tty1 autologin `clevos` → **Weston kiosk-shell** → **Firefox kiosk** (Mozilla deb, not snap). Same web tip stack as Profile C (not Skia). Orientation: [`CROSS_PLATFORM_STACK.md`](CROSS_PLATFORM_STACK.md). No GNOME, no display manager. Crash-loop guard drops to the tty1 shell after 5 fast exits; `CLEVOS_KIOSK=0` in `kiosk.env` (or `touch /run/clevos-nokiosk`) skips it |
| Start page | local tip host `http://127.0.0.1:8090/` (`clevos-web.service`, works offline). Change `CLEVOS_URL` in `/etc/clevos/kiosk.env` (e.g. `https://clevos-five.vercel.app/`) |
| Relay server | `relay-gateway.service` on **`0.0.0.0:8088`** (SI/MCP LAN peers; host-only preferred), **IRC mesh on** (`/etc/clevos/relay.env` from `enable-fleet-mesh.sh`); seed at `/opt/clevos/si-cache/`. LAN gateway hybrid — public fleet roles: [`PROFILE_GATEWAY.md`](PROFILE_GATEWAY.md) · ports: [`SERVER_PORTS.md`](SERVER_PORTS.md) |
| IRC | `clevos-ergo.service` — Ergo hub, loopback `:6667` + self-signed TLS `:6697` on the LAN; first boot registers a NickServ account = hostname (`clevos-mesh-register.service`, creds in `/var/lib/clevos/irc-mesh.env`, 0600) |
| IPFS | `clevos-ipfs.service` — Kubo `lowpower` profile, peer id minted on first boot (`--no-ipfs` to skip) |
| GitFS | `clevos-gitfs` in `/usr/local/bin` + `fuse3` (`/opt/clevos/scripts/gitfs-mount.sh`) |
| Also shipped | `clevos-notepad` binary, all `relay-os/scripts/` under `/opt/clevos/scripts`, `/opt/clevos/BUILDINFO` |
| Heavy apps | not installed; Flatpak / Chrome / Cursor install normally (same Ubuntu ABI) |
| Kernel | generic kernel via `linux-image-virtual` (26.04 base modules already carry `virtio-gpu`, `vmwgfx`, `vboxvideo`). Real laptops: add `--firmware` (pulls `linux-generic` + linux-firmware, ~1 GiB) |

**Per-clone identity:** `--seal` wipes machine-id, ssh host keys, Ergo db, IPFS repo and resets the hostname; `clevos-firstboot.service` then sets hostname `clevos-<machine-id[:6]>`, regenerates ssh keys, writes the Ergo config and inits IPFS. Two clones of one OVA therefore get distinct IRC mesh accounts and IPFS peer ids.

**Login:** `clevos` / `clevos` on the console, member of `sudo` (change it: `passwd`). SSH is key-only (Ubuntu cloud default); `run-appliance.sh` injects your key for smoke tests (`--sudo` adds passwordless sudo inside the throwaway overlay). Text console: `Ctrl+Alt+F2` is Weston's VT switch on real keyboards, but injected keys (QEMU QMP / VirtualBox scancodes) did not switch VTs in testing — use **host-only SSH**, VirtualBox UART (`--uartmode1 tcpserver 2345`, cmdline already `console=ttyS0`), or set `CLEVOS_KIOSK=0` to land in the tty1 shell.

**Why Weston, not cage:** cage 0.2.1 (wlroots 0.19, the 26.04 package) aborts with `wlr_xdg_surface_schedule_configure: Assertion 'surface->initialized' failed` as soon as Firefox 161 maps its window — reproduced on the host with the headless backend. Weston 14 kiosk-shell runs the same Firefox stably and exits with its client, which the kiosk loop relies on.

## Build (this host, no sudo)

Needs `/dev/kvm` rw, `qemu-system-x86_64`, `qemu-img`, `xorriso`; VirtualBox only for the OVA.

```bash
cd relay-os
scripts/image/build-payload.sh [--build]   # dist/clevos-payload.tar.gz (gateway + gitfs + notepad + scripts + web/ + si-cache/)
scripts/image/build-appliance.sh           # dist/clevos-appliance-<ver>.qcow2 (~5-10 min)
scripts/image/run-appliance.sh             # smoke boot: overlay disk, ssh -p 2222 clevos@127.0.0.1
CLEVOS_VM_DIR=~/VMs/clevos-appliance scripts/vm/qmp.py shot /tmp/kiosk.png
scripts/image/export-ova.sh                # dist/clevos-appliance-<ver>.ova (VMSVGA; --graphics vboxvga on KVM hosts)
scripts/image/publish.sh --serve           # SHA256SUMS + index.html on http://<lan-ip>:8099/
```

`build-payload.sh` excludes `web/.env*` and `web/.vercel` — never ship Vercel env pulls. The payload never contains IRC/fleet credentials; mesh accounts are minted per machine at first boot.

### Refresh VirtualBox `clevos-appliance`

Replace the imported disk (or re-import the OVA) after a new `export-ova.sh`. Keep `nic2=hostonly` (`vboxnet0`) for SI peer smoke.

```bash
# Option A — re-import (clean identity; firstboot remints IRC/IPFS)
VBoxManage controlvm clevos-appliance poweroff || true
VBoxManage unregistervm clevos-appliance --delete
VBoxManage import dist/clevos-appliance.ova --vsys 0 --vmname clevos-appliance
VBoxManage modifyvm clevos-appliance --nic2 hostonly --hostonlyadapter2 vboxnet0 \
  --graphicscontroller vboxvga   # if host has KVM loaded
VBoxManage startvm clevos-appliance --type headless

# Option B — swap VDI only (keeps VM UUID/NICs; still sealed image → new firstboot)
# VBoxManage storageattach … --medium none; replace .vdi from qemu-img convert of new qcow2

# Host-only SI smoke (after DHCP on enp0s8):
GUEST=$(VBoxManage guestproperty get clevos-appliance /VirtualBox/GuestInfo/Net/1/V4/IP 2>/dev/null | awk '{print $2}')
# guestproperty often empty — fall back to: ssh + ip -4 -br a, or nmap 192.168.56.0/24
curl -sS "http://${GUEST:-192.168.56.101}:8088/api/si-cache"
curl -sS "http://${GUEST:-192.168.56.101}:8088/api/mcp/clevos-os?health=1"
```

## Netinst / bare metal

1. Install **Ubuntu Server 26.04** (minimal; enable OpenSSH). Netboot or the server ISO both work; nothing else needs selecting.
2. On the build host: `scripts/image/publish.sh --serve`.
3. On the target:

   ```bash
   curl -fsSL http://<build-host>:8099/clevos-provision.sh | sudo bash -s -- \
     --payload http://<build-host>:8099/clevos-payload.tar.gz --firmware
   sudo reboot
   ```

   Flags: `--no-kiosk` (headless gateway node), `--no-ipfs`, `--url URL`.

Autoinstall users can call the same script from `late-commands` (`curtin in-target -- bash -c 'curl … | bash -s -- --payload …'`).

## Minimum hardware

From the measured budgets ([`LEAN_BUDGETS.md`](LEAN_BUDGETS.md)) and the appliance smoke below:

| | Minimum | Recommended |
|-|---------|-------------|
| CPU | x86-64 (v1), 2 cores | 4 cores |
| RAM | 2 GiB (kiosk + all services idle at ~1.0 GiB used) | 4 GiB |
| Disk | 8 GiB (2.1 GiB used after install) | 16 GiB+ |
| GPU | none (llvmpipe software rendering) | any Mesa-supported GPU |
| Firmware | BIOS (image boots BIOS; netinst path supports UEFI too) | — |

Compared with the Profile C GNOME guest (1.6 GiB used idle, see [`VIRTUALBOX.md`](VIRTUALBOX.md#runs)), dropping GNOME/GDM saves ~0.6 GiB with the same Firefox kiosk.

## Runs

Newest first.

### 2026-12-05 — first appliance build + KVM smoke

| Check | Result |
|-------|--------|
| `build-appliance.sh` (Ubuntu 26.04 minimal cloud image, QEMU/KVM, no sudo) | OK — ~3 min provision; compressed qcow2 **~1.0 GiB** (12 GiB virtual); payload 74 MiB |
| Boot → tty1 autologin → Weston kiosk → Firefox on `http://127.0.0.1:8090/` | OK — clevos home renders offline ([screenshot](img/clevos-appliance-kiosk.png)) |
| `export-ova.sh` → `VBoxManage import` → boot in VirtualBox 7.2.6 | OK — OVA **~960 MiB**; boots to the kiosk ([screenshot](img/clevos-appliance-ova-vbox.png)); ACPI power button shuts down cleanly. Imported copy kept as VirtualBox VM `clevos-appliance` (VBoxVGA, ssh NAT 127.0.0.1:2223) |
| Per-clone identity | OK — three boots of the same image got `clevos-d7ec61`, `clevos-5286df`, `clevos-a75543` |
| `clevos-web`, `clevos-ergo` (127.0.0.1:6667 + `*:6697` TLS), `clevos-ipfs` (4001/5001), `relay-gateway` (`0.0.0.0:8088` + SI seed) | all active |
| Mesh on without manual IRC config | OK — first boot registers NickServ account = hostname; `/internal/irc/status` → `{"account":"clevos-a75543","channel":"#relay","connected":true}` |
| `clevos-gitfs` mount in the guest | OK — `HEAD/ branches/ tags/`, file read, `fusermount3 -u` |
| IPFS identity | OK — unique peer id per clone (`12D3KooW…`) |
| Idle memory (4 GiB guest, kiosk up) | **1.0 GiB used**; Firefox ≈ 413 MiB main + content procs, Weston 143 MiB, Kubo 138 MiB |
| Disk used | 2.1 GiB of 11 GiB root |

Service checks ran on the KVM boot; the VirtualBox boot shares the same image (only the screen was checked there — the OVA is key-only ssh by design and the kiosk keeps keyboard focus).

Fixed along the way: minimal cloud images ship **no initramfs** and boot root off built-in virtio-blk, so the first OVA panicked on VirtualBox SATA (`VFS: Unable to mount root fs`) — provision now installs `initramfs-tools` (generic `MODULES=most`), drops `40-force-partuuid.cfg` and regenerates GRUB; cloud-init seed must be a virtio disk (no AHCI CD-ROM path at boot either); 26.04's Rust `tee` dies with EIO when serial-getty resets ttyS0 (log to file + `tail -F` instead); gateway needs `WorkingDirectory` for its `logs/`; the mesh-register port probe needs bash (`/dev/tcp`), not dash.
