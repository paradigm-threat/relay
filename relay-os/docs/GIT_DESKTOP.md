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
| GitFS | Set `GITFS_BIN` to a compatible FUSE git mount; script falls back to worktree symlinks |
| Profile C | No mount required — Finder uses working trees |

**Packaging status (2026-12-05):** no `gitfs` in Ubuntu 26.04 archives; PyPI `gitfs` 0.5.1 (presslabs, 2019) fails to build on Python 3.14 (pins an old `pygit2`/`cffi`). FUSE itself is fine (`/dev/fuse` 0666, `fusermount3` present). Options for the OS image — **decision needed before Phase 9**:

1. **Native read-only GitFS** in Rust (`fuser` + `git2`, both already in the dependency tree style of `relay-client-desktop`): mount `HEAD` + branches read-only; writes go to the working tree. Smallest, matches the native-components rule.
2. Vendor presslabs gitfs in a pinned Python 3.11 venv — heavy, unmaintained upstream.
3. No FUSE: keep worktree symlinks (current fallback) and surface git state via libgit2 in Finder.

Finder lists GitFS mount paths when present; otherwise the working tree. Dirty/clean and branch metadata surface as Finder badges (scaffold).

## Overlay auto-commit

Optional; **Settings off by default**. Live reload watches the filesystem regardless of commits.
