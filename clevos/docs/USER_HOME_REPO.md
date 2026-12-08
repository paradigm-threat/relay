# User home Git tip (portable ClevOS experience)

**Status:** Profile C default  
**Related:** [`GIT_DESKTOP.md`](GIT_DESKTOP.md) · [`SHELL_HOOK.md`](SHELL_HOOK.md) · [`PROFILE_C_UBUNTU.md`](PROFILE_C_UBUNTU.md) · [`IPFS.md`](IPFS.md) · [`FLEET_MESH.md`](FLEET_MESH.md)

## Intent

The **per-user home Git tip** (`~/.clevos/home/`) carries the portable desktop experience: hooks, desktop pins, folder metadata, and **IPFS pointers** — never raw binaries. Moving to another machine = clone this tip + pin CIDs.

## Layout

```
~/.clevos/home/          # git tip (CLEVOS_HOME_REPO)
  hooks/client/          # Fleet wallpaper hook, widgets, overlays
  desktop/pins.json      # pinned apps / layout
  folders/               # folder metadata only
  assets/*.ipfs.json     # CID pointers
  .gitignore             # binaries forbidden (repo-rules)
  REPO_RULES.md
  .relay.yaml
```

Companion roots (also git):

| Root | Path | Role |
|------|------|------|
| Shell overlay | `~/.clevos/shell/` | Live CS chrome overlay over system tip |
| Desktop | `~/Desktop` | User documents (git + IPFS for media) |
| System tip | `tips/clevos-home` | Product shell (replaceable by update) |

## Init

```bash
./scripts/ensure-user-home-repo.sh
# also runs ensure-shell-overlay.sh + init-git-desktop.sh
```

Env: `CLEVOS_HOME_REPO` (default `~/.clevos/home`), `CLEVOS_SHELL_OVERLAY`, `CLEVOS_DESKTOP`.

## Sync / backup

1. Commit text + IPFS pointer JSON in the home tip.
2. `git push` to a private forge remote (user-owned).
3. Pin CIDs via local IPFS / mesh warm — see [`IPFS.md`](IPFS.md).
4. On a new host: clone home tip → `ensure-user-home-repo.sh` → Profile C installer → open ClevOS.

Fleet mesh free-ride is for thin catalog tips + SI Cache B — **not** raw Desktop blobs ([`FLEET_MESH.md`](FLEET_MESH.md)).

## Forbidden in git

Same as Desktop / tip rules: `target/`, WASM artifacts, media, credentials. Use `assets/<name>.ipfs.json` pointers only ([`templates/repo-rules/`](../templates/repo-rules/)).
