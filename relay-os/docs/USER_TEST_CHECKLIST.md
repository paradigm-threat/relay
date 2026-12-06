# User test checklist — clevos smoke VM

**Status (2026-12-05):** both VMs are **powered off** and ready. Nothing below needs DNS, fleet IRC credentials, or secrets.

Two copies of the same installed Ubuntu 24.04 guest exist — use **one at a time, never both running**:

| VM | Hypervisor | Where it shows up |
|----|------------|-------------------|
| `clevos-smoke` | **KVM / libvirt** (default, fastest) | **Virtual Machine Manager** (`virt-manager`) — *not* in VirtualBox |
| `clevos-smoke-vb` | **VirtualBox 7.2.6** (copy, for OVA sharing) | **VirtualBox** Manager |

Why two apps: KVM is built into the Linux kernel, so `virt-manager` is the native, faster default for this host. VirtualBox keeps its own VM list and never shows libvirt VMs — that is why VirtualBox looked empty before. `scripts/vm/import-to-virtualbox.sh` made the VirtualBox copy.

Guest login (both): user **`clevos`**, password **`clevos`**. It auto-logs in and opens Firefox in kiosk mode at the Profile C URL **<https://clevos-five.vercel.app/>**.

## 0. One time: activate the VM groups

The installer added you to `libvirt`, `kvm`, and `vboxusers`, but your current desktop login predates that. **Log out and back in** (or reboot). Check:

```bash
id -nG | tr ' ' '\n' | grep -E '^(libvirt|kvm|vboxusers)$'    # expect all three
```

Until then, a terminal-only workaround is `newgrp libvirt` (that shell only), or prefix commands with `sg libvirt -c '…'`. Apps launched from the GNOME menu only pick up the groups after a re-login.

## 1. Open the VM app

**KVM (recommended):**

- Press **Super** (Windows key) → type **Virtual Machine Manager** → Enter. Or run `virt-manager` in a terminal.
- If it shows *"QEMU/KVM — Not Connected"*, double-click that line. If it asks for a password, you have not re-logged in yet (step 0).

**VirtualBox:**

- Press **Super** → type **VirtualBox** → Enter. Or run `virtualbox` in a terminal.
- `clevos-smoke-vb` is in the left list.

## 2. Start the VM

| | KVM | VirtualBox |
|--|-----|------------|
| GUI | Select **clevos-smoke** → **Open** → ▶ (Power on) | Select **clevos-smoke-vb** → **Start** |
| Terminal | `virsh -c qemu:///system start clevos-smoke` then `virt-manager --connect qemu:///system --show-domain-console clevos-smoke` | `VBoxManage startvm clevos-smoke-vb` |

Boot to desktop takes about 30–60 s. If a login screen appears instead of the kiosk, sign in as `clevos` / `clevos`.

## 3. Click-test Profile C

- [ ] clevos home loads full screen: header **clevos** with a clock and **Dark** button, five tiles (Notepad, Movies, Chat, Finder, Settings), and an **All apps** dock
- [ ] **Finder** opens as a window; drag it by the title bar and resize it from a corner
- [ ] **Settings** opens; its IPFS toggles show **on** by default
- [ ] **Maximize** a window, then restore it
- [ ] **Hide** (minimize) a window → it appears in the dock → click it to restore
- [ ] **Dark / Light** toggle: the shell *and* open app windows switch together (theme-sync fix)
- [ ] **Notepad** opens and you can type (WASM editor)
- [ ] **Chat** opens the clevertree.chat wrapper
- [ ] **Movies** opens flashbackrepository.org (needs guest internet)
- [ ] Optional: **Alt+F4** closes Firefox; log out and back in → kiosk relaunches

Record anything odd (screenshot plus a note) in the *Runs* table in [`VIRTUALBOX.md`](VIRTUALBOX.md#runs).

## 4. Shut down

- Inside the guest: the power menu at the top right, or close Firefox and use the GNOME menu.
- From the host: `virsh -c qemu:///system shutdown clevos-smoke` / `VBoxManage controlvm clevos-smoke-vb acpipowerbutton`.

Free memory before you start the other copy (each one uses 6 GiB).

## Troubleshooting

| Symptom | Fix |
|---------|-----|
| VirtualBox list is empty | You are looking for the KVM VM — open **Virtual Machine Manager** instead, or run `scripts/vm/import-to-virtualbox.sh` (KVM VM must be shut off) |
| `virt-manager` asks for a password / "permission denied" on libvirt socket | Re-login (step 0), or `sg libvirt -c virt-manager` |
| VirtualBox guest stuck on the Ubuntu splash | Display adapter must be **VBoxVGA** (Settings → Display); VMSVGA freezes on this host because VirtualBox runs on the KVM backend |
| VirtualBox: "VT-x/AMD-V is being used by another hypervisor" | A KVM VM is still running — shut `clevos-smoke` down first |
| Kiosk shows an error page | The guest needs internet (NAT). Check with `ping -c1 vercel.com` in a guest terminal (Ctrl+Alt+T after Alt+F4) |
| Want SSH | KVM: `ssh clevos@$(virsh -c qemu:///system domifaddr clevos-smoke \| awk '/ipv4/{sub(/\/.*/,"",$4);print $4}')`. VirtualBox: `VBoxManage controlvm clevos-smoke-vb natpf1 "ssh,tcp,127.0.0.1,2222,,22"` then `ssh -p 2222 clevos@127.0.0.1` |

## Later (needs you)

- **clevos.app DNS** — registered at Namecheap with Vercel nameservers but not attached to a Vercel project; add it only after you confirm which team/project ([park notes](CLEVOS_APP_PARK.md)).
- **Fleet IRC on pub1** — needs `RELAY_IRC_ACCOUNT` / `RELAY_IRC_PASSWORD` (or CertFP) from fleet ops ([FLEET_MESH](FLEET_MESH.md)).
- **SI Console smoke (appliance / local gateway)** — open Console; confirm topics include **Finder** / **File history** / **Unorganized**; ask “find …” and “show file history rules”; Approve/Cancel a pending job in the SI panel. Architecture: [`SI_TWOFOLD_CACHE.md`](SI_TWOFOLD_CACHE.md) · checklist context [`CHAT.md`](CHAT.md).
