# NobiServ clevos hub

LAN hub on QNAP TS-X41 (armv7): **gateway-slim blob HTTP** (`clevos-blobd`) + **Ergo** + **house-radio** + **IRC SYNC→fetch**. No on-box SI/MCP.

## Layout

```
~/clevos-hub/
  bin/          clevos-blobd, *.py, start-hub.sh, stop-hub.sh
  home/         home tip working tree (day.md + fleet/*.json)
  state/        active_plan.json, pidfiles, ergo/
  logs/
  hub.env
```

## Build (off-box)

```bash
./scripts/nobiserv-hub/build-blobd.sh
# → dist/linux-armv7/clevos-blobd (+ tarball)
```

## Install on NobiServ

```bash
# from laptop (as ari)
rsync -a scripts/nobiserv-hub/ ari@10.0.0.109:~/clevos-hub-src/
ssh ari@10.0.0.109 'cd ~/clevos-hub-src && ./install-hub.sh'
# Ergo armv6
ssh ari@10.0.0.109 'CLEVOS_ERGO_LAN=1 ERGO_HOME=$HOME/clevos-hub/bin/ergo-opt \
  CLEVOS_ERGO_STATE=$HOME/clevos-hub/state/ergo \
  ~/path/to/ergo-local.sh install && cp -f $HOME/clevos-hub/bin/ergo-opt/ergo $HOME/clevos-hub/bin/ergo'
```

QTS web off + keep_services re-arm (root once):

```bash
sudo ~/clevos-hub/bin/install-root.sh
# Optional: CLEVOS_BLOBD_BIND=0.0.0.0:80 in hub.env after setcap/root
```

`keep_services.sh` re-arms hub after 08:00 wake. QTS Python lives at `/usr/local/bin/python2.7` (ssl); tip HTTP binary is **musl-static** armv7.

## Fleet / schedule

Home tip files (shared with Win/Linux/Android):

| File | Role |
|------|------|
| `hooks/client/fleet/servers.json` | allowlist + hub Ergo |
| `hooks/client/fleet/channels.json` | `#clevos-global` tip_sync (`SYNC` + `ERR` only) |
| `hooks/client/fleet/automation.json` | nobiserv=`broadcast`, others=`local` |
| `hooks/client/schedules/day.md` | 10/13/19/23 + SomaFM pools |

pub1 publishes → IRC `SYNC` → `sync_fetch.py` ff-fetch → `schedule_apply.py` → `house_radio.py` RTP `239.255.77.90:5011`.

## DLNA (clevos-dms)

Replaces MultimediaConsole/QDMS. Device name **ClevOS Media** on `:8200` (dual-run `:8201` until root cutover). Advertises over **SSDP/UPnP** (`:1900` with `SO_REUSEPORT` beside stock QDMS) so VLC/LG see it under Local Network → Universal Plug'n'Play. Prefers `library-index.jsonl` (streamed line-by-line); set `CLEVOS_DMS_LIBRARY=0` for House-only (lighter RSS on 1 GiB NAS).

| Root | Source |
|------|--------|
| Root | Music (Library), Videos, Photos, Folders (House), Library |
| House | `Public/{Videos,Music,Photos}` (ObjectIDs percent-encoded; `+` / `%20` aliases accepted) |
| Library | `tips/clevos-music` (Tracks / Artists / Albums / Genres / Playlists); bytes via local files or Bunny proxy |

See [`dms/TREE.md`](dms/TREE.md). Build: `./build-dms.sh`.  
Fast Library load: `python3 dms/build-library-index.py /path/to/clevos-music` → `library-index.jsonl` (ship with tip).

## Smoke

```bash
./scripts/nobiserv-hub/smoke-hub.sh
# on NAS after deploy:
#   curl http://127.0.0.1:8088/hooks/client/schedules/day.md
#   curl http://127.0.0.1:8200/device.xml
#   ffmpeg → rtp://239.255.77.90:5011 (QNAP ffmpeg needs http:// ice URLs)
#   Ergo :6667 / TLS :6697
```

**One-time root:** `sudo ~/clevos-hub/bin/install-root.sh` (keep_services re-arm + qts-web-off; force-off stock DLNA). Tip HTTP stays on `:8088` until setcap/root binds `:80`.
