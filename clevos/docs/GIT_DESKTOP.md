# Git-first desktop + GitFS

**Status:** Phase 13 · SI curation Phase **16**  
**Related:** [`USER_HOME_REPO.md`](USER_HOME_REPO.md) · [`SHELL_HOOK.md`](SHELL_HOOK.md) · [`PROFILE_C_UBUNTU.md`](PROFILE_C_UBUNTU.md) · [`IPFS.md`](IPFS.md) · [`FINDER.md`](FINDER.md) · [`FINDER_SEARCH.md`](FINDER_SEARCH.md) · [`SI_OS_CURATION.md`](SI_OS_CURATION.md) · [`SI_ROUTINE_CACHE.md`](SI_ROUTINE_CACHE.md) · [`SI_OS_MCP.md`](SI_OS_MCP.md)

## Defaults

1. **User home tip** (`~/.clevos/home/` or `$CLEVOS_HOME_REPO`) is the **portable OS experience** — hooks, desktop pins, folder metadata, IPFS pointers (`scripts/ensure-user-home-repo.sh`). See [`USER_HOME_REPO.md`](USER_HOME_REPO.md).
2. **User desktop** (`~/Desktop` or `$CLEVOS_DESKTOP`) is a **git repo** after first boot (`scripts/init-git-desktop.sh`).
3. **Shell overlay** `~/.clevos/shell/` is its own git repo (not a dirty fork of the system tip).
4. Repos **must** follow Relay tip/repo rules (layout, ignore, no binary blobs in history).
5. **Full OS (Profiles A/B):** mount desktop + shell tip via **GitFS** ([`scripts/gitfs-mount.sh`](../scripts/gitfs-mount.sh)). Profile C uses a normal working tree + `libgit2` until GitFS is available.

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

**Default: [`native/clevos-gitfs`](../native/clevos-gitfs)** — read-only Rust FUSE mount (`fuser` + `git2`), 1.2 MiB release binary, no `libfuse-dev` (mounts through `fusermount3`).

```bash
./scripts/install-native-gitfs.sh            # → ~/.local/bin/clevos-gitfs
./scripts/gitfs-mount.sh --desktop ~/Desktop --tip "$ROOT/tips/clevos-home"
ls ~/clevos-gitfs/shell-tip/HEAD             # tip tree at HEAD; branches/ and tags/ alongside
fusermount3 -u ~/clevos-gitfs/shell-tip      # unmount (or Ctrl-C a foreground clevos-gitfs)
```

Layout: `HEAD/`, `branches/<name>/`, `tags/<name>/` (ref `/` shown as `%2F`). Opening a subdirectory of a work tree (a tip inside the monorepo) scopes every ref to that subtree. `HEAD/` follows new commits within ~1s. The mount is `ro` — **writes go to the working tree**, then commit.

### Package notes (full OS)

| Need | Notes |
|------|-------|
| FUSE | `fuse3` (`fusermount3`) on Ubuntu; no dev headers needed |
| GitFS | `gitfs-mount.sh` picks `clevos-gitfs` on `PATH` → crate `target/release` → legacy `gitfs`; `GITFS_BIN` overrides; falls back to worktree symlinks |
| Profile C | No mount required — Finder uses working trees |

**Decision (2026-12-05):** option 1 below shipped as the default.

1. **Native read-only GitFS** in Rust — **chosen**; smallest, matches the native-components rule.
2. Vendor presslabs gitfs in a pinned Python 3.11 venv — rejected: no Ubuntu 26.04 package, PyPI `gitfs` 0.5.1 fails to build on Python 3.14, unmaintained upstream.
3. No FUSE: worktree symlinks — kept as the fallback when no binary is installed.

**Smoke (host, 2026-12-05):** mounted the monorepo and `tips/clevos-home`; read files through `HEAD/` and `branches/main/`, exec bits preserved, `touch` → `Read-only file system`, clean unmount via both `fusermount3 -u` and Ctrl-C. **Re-smoke same day:** background `clevos-gitfs REPO MOUNT &` → `HEAD/` · `branches/` · `tags/` + RO `touch` fail + `fusermount3 -u` (do **not** pipeline `gitfs-mount.sh` in a way that waits on FUSE — mounts are backgrounded but tooling that blocks on the script/session still hangs). KVM appliance guest GitFS already green ([`IMAGE.md`](IMAGE.md)); KVM `:2222` not up this pass. **VB OVA SSH** (`:2223` banner hang) blocks in-guest re-check — do not wait on that path.

Finder lists GitFS mount paths when present; otherwise the working tree. Dirty/clean and branch metadata surface as Finder badges (scaffold). Search/index treats GitFS roots as Pass **B** crawl targets; tombstones (Pass **C**) complement git history rather than replacing it — [`FINDER_SEARCH.md`](FINDER_SEARCH.md).

## Overlay auto-commit

Optional; **Settings off by default**. Live reload watches the filesystem regardless of commits.

**SI curation (Phase 16):** when enabled, **SI** (not a hidden daemon) decides cadence, allowlists, and text-vs-binary policy, then commits via **OS MCP** `os_git_*` / `si_curation_*` tools. **Default cadence is daily** (reasoned messages + topic/branch batching — meaningful history, not per-file archives). Binaries become **IPFS pointers** in history — see [`SI_OS_CURATION.md`](SI_OS_CURATION.md). Console topic **File history** (`file-history`) and seed templates `os.curation.*` / `os.git.*` keep basic ops **offline-first** ([`SI_ROUTINE_CACHE.md`](SI_ROUTINE_CACHE.md) · [`SI_TWOFOLD_CACHE.md`](SI_TWOFOLD_CACHE.md)). **C2–C5 + Desktop:** Settings History curation, dual-root commits (shell overlay + Desktop when `init-git-desktop.sh` has been run), daily/idle scheduler, pointer-only binaries, hit-rate stats. Home-wide still deferred. Desktop / shell histories stay **node-local** — fleet mesh free-ride is for thin catalog tips + SI Cache B, not raw Desktop ([`FLEET_MESH.md`](FLEET_MESH.md)).
