# VM test recipe (KVM default, VirtualBox secondary)

**Just want to click-test?** → [`USER_TEST_CHECKLIST.md`](USER_TEST_CHECKLIST.md) (open virt-manager or VirtualBox, start the VM, log in as `clevos`/`clevos`, what to click).

## Why

Reproduce Relay OS / clevos install on another computer without bare-metal risk. Prefer **network install** (Ubuntu netinst + HTTP bootstrap) so guests stay small.

## Hypervisor choice (2026-12-05)

Host: Ubuntu 26.04.1, kernel 7.0, Ryzen 7 5700G (AMD-V), bare metal, Secure Boot off, `/dev/kvm` present.

| Option | Verdict for clevos |
|--------|--------------------|
| **QEMU/KVM + libvirt + virt-manager** | **Default.** In-kernel, fastest, no DKMS, scriptable (`virt-install`/`virsh`), snapshots, virtio-gpu works well with GNOME Wayland guests. Guest reaches host at `192.168.122.1` on the default NAT — no port-forward dance for the bootstrap server. |
| **VirtualBox 7.2** (apt: 7.2.6) | **Secondary**, for OVA export/sharing with Windows/macOS PCs (Profile A step 6). DKMS kernel module. On AMD it coexists with loaded KVM only from 7.2.6 + kernel ≥ 6.16 (true here) — but never run a KVM VM and a VB VM at the same time. |
| GNOME Boxes | Same libvirt/QEMU underneath; fine for a quick try, too few knobs (NIC mode, firmware, snapshots) for recipe work. |
| VMware Workstation Pro | Free since 2024, good 3D, but Broadcom account download, out-of-tree modules rebuilt each kernel update. No advantage here. |
| Quickemu / Multipass | Quickemu = one-command QEMU throwaways (good alt if libvirt is unwanted). Multipass = Ubuntu *server* guests only; no desktop for Profile C. |
| UTM | macOS-only; not relevant on this host. |

**Sharing later:** libvirt disks are qcow2; convert for VirtualBox/VMware with `qemu-img convert -O vdi|vmdk`, or build the shareable OVA in VirtualBox. Network install (`install.sh` over HTTP) remains the preferred way to reproduce on another machine.

## Host setup (one time, needs sudo)

```bash
cd /home/ari/dev/relay/relay-os
scripts/vm/setup-host.sh --with-virtualbox   # drop the flag for KVM only
# then log out/in so libvirt/kvm/vboxusers groups apply (or: newgrp libvirt)
```

Installs `qemu-system-x86 libvirt-daemon-system virtinst virt-manager virt-viewer ovmf swtpm` (+ `virtualbox virtualbox-dkms virtualbox-qt` and headers), adds the user to `libvirt,kvm[,vboxusers]`, enables libvirtd and the `default` NAT network, then prints versions. Note `qemu-kvm` has no install candidate on 26.04 — the script names `qemu-system-x86` directly.

Verify:

```bash
virsh -c qemu:///system version      # libvirt 12.0.0 / QEMU 10.2.1 expected
virt-host-validate qemu
VBoxManage --version                 # 7.2.6 if installed
journalctl -k -b | grep vboxdrv      # "Enabled hardware-virtualization using KVM" = coexistence OK
```

## ISO

Downloaded and SHA256-verified:

```
~/VMs/iso/ubuntu-24.04.5.1-desktop-amd64.iso   (6.3 GB; SHA256SUMS alongside)
```

Netinst-style (Profile A, later): `ubuntu-24.04.5-live-server-amd64.iso` from `https://releases.ubuntu.com/24.04/` + minimal desktop on top.

## Suggested VM settings

| Setting | KVM (default) | VirtualBox |
|---------|---------------|------------|
| OS type | `--osinfo ubuntu24.04` | Ubuntu 64-bit |
| RAM | **8 GiB** (4 GiB minimum; Chromium in guest wants 8) | same |
| CPUs | 4 (2 minimum) | same |
| Disk | 32 GiB qcow2, virtio | 32 GiB VDI, dynamic |
| Display | SPICE + **virtio-gpu** | **VMSVGA**, 128 MiB; 3D optional (often flaky) |
| Firmware | UEFI | EFI |
| NIC | libvirt `default` NAT (host = `192.168.122.1`) | **NAT** (host = `10.0.2.2`); **Bridged** if another PC must hit the guest |

Wayland in VirtualBox can be unreliable — if the session fails, use the X11 session ("Ubuntu on Xorg") and note it in the Phase 6 report. Under KVM/virtio-gpu, Wayland is normally fine.

## First smoke VM — Profile C (web fullscreen)

```bash
cd /home/ari/dev/relay/relay-os
scripts/vm/create-smoke-vm.sh            # KVM: defines + boots "clevos-smoke" from the ISO
virt-manager --connect qemu:///system --show-domain-console clevos-smoke
# VirtualBox instead (opens its GUI):
scripts/vm/create-smoke-vm.sh --vbox
```

Overrides: `--name`, `--iso`, `--url`, or env `CLEVOS_VM_RAM_MB`, `CLEVOS_VM_CPUS`, `CLEVOS_VM_DISK_GB`.

### Unattended (KVM, no installer clicks)

```bash
sg libvirt -c 'scripts/vm/create-smoke-vm.sh --autoinstall'   # sg only until you re-login after setup-host
```

Boots `casper/vmlinuz` from the ISO with `autoinstall` and a NoCloud seed CD (`~/VMs/seed/<name>/seed.iso`, rendered from [`scripts/vm/autoinstall/user-data`](../scripts/vm/autoinstall/user-data)). The desktop installer runs on its own (~10–20 min) and powers off; then `virsh -c qemu:///system start clevos-smoke`. The installed guest has:

- user `clevos` / password `clevos` (NAT-only smoke VM), GDM autologin, no initial-setup or screen lock
- `openssh-server` with the host's `~/.ssh/id_ed25519.pub` authorized
- `/usr/local/bin/guest-smoke-c` (copy of `scripts/vm/guest-smoke-c.sh`) autostarted on login → Firefox `--kiosk` at `--url` (default clevos-five)

```bash
IP=$(virsh -c qemu:///system domifaddr clevos-smoke | awk '/ipv4/{sub(/\/.*/,"",$4);print $4}')
ssh clevos@$IP
virsh -c qemu:///system screenshot clevos-smoke /tmp/smoke.png
```

### Same guest in VirtualBox

libvirt VMs never appear in the VirtualBox Manager. To get a VirtualBox copy of the installed smoke guest (KVM VM must be shut off; no sudo):

```bash
scripts/vm/import-to-virtualbox.sh        # → "clevos-smoke-vb" in VirtualBox (6 GiB / 4 vCPU, EFI, NAT)
VBoxManage startvm clevos-smoke-vb        # or VirtualBox GUI → Start
```

It streams the qcow2 out through `virsh vol-download`, converts it to VDI (~8 GiB, about 1 min), and registers the VM with a SATA disk. Display is **VBoxVGA**: with VMSVGA the guest's `vmwgfx` driver logs "unsupported hypervisor" (VirtualBox 7.2 runs on the KVM backend here) and the screen stays on the boot splash, even though the guest has booted and SSH works.

### Interactive

In the guest:

1. **Fastest:** choose *Try Ubuntu* (live session, nothing installed). **Durable:** *Install Ubuntu* (~10 min), reboot, eject ISO.
2. Get the smoke script and run it. From the host, serve the repo:
   ```bash
   python3 -m http.server 8080 --directory /home/ari/dev/relay/relay-os
   ```
   In the guest terminal (KVM; use `10.0.2.2` under VirtualBox NAT):
   ```bash
   curl -fsSL http://192.168.122.1:8080/scripts/vm/guest-smoke-c.sh | bash
   ```
   Without the host server: `sudo snap install chromium && chromium --app=https://clevos-five.vercel.app/ --start-fullscreen`
3. Check: clevos home fullscreen, icons open as windows, F11/Alt+F4 work. Record in the checklist below.

Cleanup / redo:

```bash
virsh -c qemu:///system destroy clevos-smoke
virsh -c qemu:///system undefine clevos-smoke --nvram --remove-all-storage
# VirtualBox: VBoxManage unregistervm clevos-smoke --delete
```

## Install paths

### A — Whole OS guest

1. Attach Ubuntu 24.04+ **netinst** ISO (or server ISO + minimal desktop).
2. Install over network (guest needs outbound HTTP/HTTPS).
3. Install session packages (COSMIC or lean WM).
4. Run bootstrap `--profile=os` (Phase 7+) or manual tip host + gateway.
5. Smoke: browser in guest; optional Cursor `.deb`.
6. Share: VirtualBox **File → Export Appliance** (OVA), or `qemu-img convert` the qcow2.

### C — Web fullscreen guest (fastest)

1. Ubuntu desktop VM (see *First smoke VM* above).
2. Bootstrap `--profile=web`, or `guest-smoke-c.sh` / Chromium `--app=` at the gateway.
3. No DE replacement; validates lean + network bootstrap for profile C.

### B — IDE guest

Same as C but install native tip host when available.

## Hosting bootstrap for the guest

On the **host** (this Ubuntu box) during early phases:

```bash
cd /home/ari/dev/relay/relay-os
python3 -m http.server 8080 --directory .
# Guest (KVM default NAT):   curl http://192.168.122.1:8080/scripts/install.sh
# Guest (VirtualBox NAT):    curl http://10.0.2.2:8080/scripts/install.sh
# Guest (bridged, any):      curl http://<HOST_LAN_IP>:8080/scripts/install.sh
```

## Runs

| Date | Hypervisor | Install | Session | Result |
|------|------------|---------|---------|--------|
| 2026-12-05 | KVM (libvirt 12.0, 6 GiB / 4 vCPU, NAT) | `--autoinstall`, 24.04.5 desktop minimal, ~9 min unattended | GNOME Wayland, Firefox kiosk | Profile C **pass**: home icons, Finder + Settings windows, light/dark toggle, maximize, hide → dock restore. Idle 1.6 GiB used. |
| 2026-12-05 | VirtualBox 7.2.6 (KVM backend, 6 GiB / 4 vCPU, NAT, EFI) | `import-to-virtualbox.sh` copy of the KVM guest | GNOME, Firefox kiosk | Boots to clevos home in ~60 s with **VBoxVGA** ([screenshot](img/vm-smoke/virtualbox-profile-c.png)); VMSVGA freezes on the splash (vmwgfx). Click-test pending user. |

## Checklist per run

- [ ] Hypervisor: KVM / VirtualBox
- [ ] Netinst completed with network (or live session for quick C smoke)
- [ ] Profile used: `os` / `ide` / `web`
- [ ] NIC mode: NAT / bridged
- [ ] Session: Wayland / X11
- [ ] Session idle RSS note (see LEAN_BUDGETS.md)
- [ ] Browser fullscreen clevos works (profile C)
- [ ] OVA exported or bootstrap URL recorded for second machine
