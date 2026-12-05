# VirtualBox test recipe

## Why

Reproduce Relay OS install on another computer without bare-metal risk. Prefer **network install** (Ubuntu netinst + HTTP bootstrap) so guests stay small.

## Suggested VM settings

| Setting | Value |
|---------|--------|
| OS type | Ubuntu 64-bit |
| RAM | **4 GiB** minimum (8 GiB if testing Chrome inside guest) |
| CPUs | 2+ |
| Disk | 32+ GiB VDI, dynamically allocated |
| Display | **VMSVGA**; 128 MiB video; 3D optional (often flaky) |
| Firmware | EFI if required by distro ISO |
| NIC | **NAT** for netinst mirrors; **Bridged** if another PC must hit guest services |

Wayland in VB can be unreliable — if the session fails, use X11 session or XWayland fallback and note it in the Phase 6 report.

## Install paths

### A — Whole OS guest

1. Attach Ubuntu 24.04+ **netinst** ISO (or server ISO + minimal desktop).
2. Install over network (guest needs outbound HTTP/HTTPS).
3. Install session packages (COSMIC or lean WM).
4. Run bootstrap `--profile=os` (Phase 7+) or manual tip host + gateway.
5. Smoke: browser in guest; optional Cursor `.deb`.
6. **File → Export Appliance** (OVA) for the other PC.

### C — Web fullscreen guest (fastest)

1. Same or lighter Ubuntu desktop VM.
2. Bootstrap `--profile=web` or point Chromium `--app=` at gateway.
3. No DE replacement; validates lean + network bootstrap for profile C.

### B — IDE guest

Same as C but install native tip host when available.

## Hosting bootstrap for the guest

On the **host** (this Ubuntu box) during early phases:

```bash
cd /home/ari/dev/relay/relay-os
python3 -m http.server 8080 --directory .
# Guest (bridged): curl http://<HOST_LAN_IP>:8080/scripts/install.sh
# Guest (NAT): use port forward Host 8080 → Guest needs host.docker.internal-style;
#   easier: Bridged, or put install.sh on a public/LAN URL.
```

## Checklist per run

- [ ] Netinst completed with network
- [ ] Profile used: `os` / `ide` / `web`
- [ ] NIC mode: NAT / bridged
- [ ] Session idle RSS note (see LEAN_BUDGETS.md)
- [ ] Browser fullscreen Relay works (profile C)
- [ ] OVA exported or bootstrap URL recorded for second machine
