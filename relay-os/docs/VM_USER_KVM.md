# Sudo-free KVM smoke VM (Profile C)

The libvirt path in [`VIRTUALBOX.md`](VIRTUALBOX.md) needs `sudo` once (`scripts/vm/setup-host.sh`). This path needs **nothing but rw on `/dev/kvm`** — true on this host via a `user:ari:rw-` ACL — and runs Ubuntu's own QEMU 10.2.1 unpacked under `~/VMs/qemu-local`.

## One-time

```bash
cd /home/ari/dev/relay/relay-os
scripts/vm/fetch-qemu-user.sh     # apt-get download (private index) + dpkg-deb -x; ~70 MB
```

Uses a private apt state dir so a stale system index doesn't 404; no packages are installed system-wide. Firmware is SeaBIOS (the `ovmf` deb is a meta-package; the Ubuntu ISO boots fine in BIOS mode).

## Launch

```bash
scripts/vm/run-smoke-vm.sh --live        # boot the ISO (Try Ubuntu), headless VNC on 127.0.0.1:5901
scripts/vm/run-smoke-vm.sh --live --gtk  # same, in a local GTK window
scripts/vm/run-smoke-vm.sh               # boot the disk once ~/VMs/clevos-smoke/installed exists
```

| Item | Value |
|------|-------|
| Accel | KVM, `-cpu host`, q35, 4 vCPU, 4 GiB (`--ram`, `CLEVOS_VM_CPUS`) |
| Disk | `~/VMs/clevos-smoke/disk.qcow2` (32 GiB sparse; used only if you install) |
| NIC | QEMU user NAT — guest reaches the **host at `10.0.2.2`** (incl. host loopback services, e.g. `http://10.0.2.2:8090/`, Ergo `10.0.2.2:6667`); host `127.0.0.1:2222` → guest ssh |
| Display | virtio-vga + usb-tablet; VNC `127.0.0.1:5901` (any VNC viewer) |
| Control | QMP socket `~/VMs/clevos-smoke/qmp.sock` |

Drive the guest from the host (no viewer needed):

```bash
scripts/vm/qmp.py shot /tmp/s.png            # screenshot
scripts/vm/qmp.py keys alt-f4 ctrl-alt-t     # key chords (QEMU qcodes)
scripts/vm/qmp.py type 'firefox --kiosk https://clevos-five.vercel.app/ &'
scripts/vm/qmp.py keys ret
scripts/vm/qmp.py click 390 218              # absolute click (guest px; CLEVOS_VM_RES=1024x640)
scripts/vm/qmp.py cmd system_powerdown       # or `quit` to kill
```

Profile C smoke recipe (live session, ~2 min): boot `--live` → Enter at GRUB → wait for *Welcome to Ubuntu* → `keys alt-f4` (close installer) → `keys ctrl-alt-t` → type `firefox --kiosk https://clevos-five.vercel.app/ &` → `keys ret`.

## Smoke results — 2026-12-05

Host Ubuntu 26.04.1 / kernel 7.0 / KVM; guest Ubuntu 24.04.5.1 desktop **live** session (GNOME Wayland), Firefox snap `--kiosk`.

| Check | Result |
|-------|--------|
| Boot to GNOME live desktop | OK (~60 s from GRUB) |
| Guest network (NAT) | OK — `wget https://clevos-five.vercel.app/` → `HTTP/1.1 200 OK` |
| clevos home fullscreen (5 icons + dock) | OK |
| Finder opens as window (title bar, list, git/IPFS badges) | OK |
| Hide to dock (–) and restore from dock | OK |
| Settings opens; maximize (□) | OK |
| Theme toggle | **Bug found + fixed**: shell toggle re-themed chrome but not app iframes (and vice versa). Fixed in `web/assets/clevos-theme.js` via `storage` event sync; verified against host `http://10.0.2.2:8090/` both directions, then deployed and re-verified in the guest on clevos-five. |
| Guest → host loopback service | OK (`10.0.2.2:8090` served `web/`) |
| Memory (live session, Firefox + clevos) | guest `used` 2.09 GiB of 3.9 GiB; Firefox main procs RSS ≈ 527 MiB (live ISO keeps squashfs cache in RAM — installed guest will be lower) |

![home](img/vm-smoke/01-home.png)
![settings + docked finder](img/vm-smoke/02-settings-finder-docked.png)
![theme desync before fix](img/vm-smoke/03-theme-desync-before-fix.png)
![theme sync after fix](img/vm-smoke/04-theme-sync-after-fix.png)

Not covered by this run: installed (non-live) guest idle RSS, Chromium `--app` (needs `snap install`, i.e. guest sudo — fine in-guest, skipped for speed), VirtualBox/OVA.
