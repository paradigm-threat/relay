# clevos-gitfs (read-only GitFS)

Native **Phase 13** GitFS: a read-only FUSE view of a git repo. Pure-Rust mount via `fusermount3` (no `libfuse-dev`); `libgit2` is vendored by `git2`.

```text
<mount>/HEAD/…             tree of the commit HEAD points at (follows new commits within ~1s)
<mount>/branches/<name>/…  each local branch (`/` in names shown as %2F)
<mount>/tags/<name>/…      each tag that peels to a commit
```

Opening a subdirectory of a work tree (e.g. `tips/clevos-home` inside the monorepo) scopes every ref to that subtree.

| Task | Command |
|------|---------|
| Tests | `cargo test` |
| Build + install to `~/.local/bin` | `../../scripts/install-native-gitfs.sh` |
| Mount desktop + shell tip | `../../scripts/gitfs-mount.sh` |
| Mount one repo | `clevos-gitfs REPO MOUNTPOINT` (Ctrl-C or `fusermount3 -u MOUNTPOINT`) |
| Inspect without FUSE | `clevos-gitfs --ls REPO HEAD/hooks` · `clevos-gitfs --cat REPO HEAD/apps.json` |

Writes never go through the mount (it is `ro`); edit the working tree and commit. See [`../../docs/GIT_DESKTOP.md`](../../docs/GIT_DESKTOP.md).
