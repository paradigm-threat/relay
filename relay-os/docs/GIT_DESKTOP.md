# Git-first desktop + GitFS

**Status:** Phase 13  
**Related:** [`SHELL_HOOK.md`](SHELL_HOOK.md) · [`IPFS.md`](IPFS.md)

## Defaults

1. **User desktop** (`~/Desktop` or `$CLEVOS_DESKTOP`) is a **git repo** after first boot (`scripts/init-git-desktop.sh`).
2. **Shell overlay** `~/.clevos/shell/` is its own git repo (not a dirty fork of the system tip).
3. Repos **must** follow Relay tip/repo rules (layout, ignore, no binary blobs in history).
4. **Full OS (Profiles A/B):** mount desktop + shell tip via **GitFS** ([`scripts/gitfs-mount.sh`](../scripts/gitfs-mount.sh)). Profile C uses a normal working tree + `libgit2` until GitFS is available.

## Repo rules template

Shipped under [`templates/repo-rules/`](../templates/repo-rules/):

| File | Purpose |
|------|---------|
| `.gitignore` | `target/`, `node_modules/`, media, build wasm dirs, secrets |
| `pre-commit` | Reject binary-ish staged files unless they are IPFS pointers |
| `README.rules.md` | Human summary of allowed layout |

Apply with `init-git-desktop.sh` or copy into a tip.

### Allowed (typical tip)

- `hooks/`, `apps.json`, CleverScript sources, docs, `.relay.yaml`
- `assets/*.ipfs.json` (CID pointers only)

### Forbidden in git

- Raw binaries, video, large WASM artifacts, `target/`, credentials
- Use IPFS: [`IPFS.md`](IPFS.md) · `scripts/ipfs-add-asset.sh`

## GitFS (full OS)

```bash
# Requires fuse + gitfs (or compatible). Profile C skips if unavailable.
./scripts/gitfs-mount.sh --desktop ~/Desktop --tip "$ROOT/tips/clevos-home"
```

### Package notes (full OS)

| Need | Notes |
|------|-------|
| FUSE | `fuse3` / `libfuse` on Ubuntu |
| GitFS | Install `gitfs` (PyPI/`pip install gitfs` historically) or set `GITFS_BIN` to a compatible FUSE git mount; script falls back to worktree symlinks |
| Profile C | No mount required — Finder uses working trees |

Finder lists GitFS mount paths when present; otherwise the working tree. Dirty/clean and branch metadata surface as Finder badges (scaffold).

## Overlay auto-commit

Optional; **Settings off by default**. Live reload watches the filesystem regardless of commits.
