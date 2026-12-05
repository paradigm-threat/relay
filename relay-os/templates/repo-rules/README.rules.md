# clevos repo rules

- Tip-like layout: `hooks/`, `apps.json`, CleverScript sources, docs OK.
- **No binary blobs** in git history.
- Media / WASM / packages → **IPFS** via `assets/<name>.ipfs.json` pointers (`docs/IPFS.md`).
- `pre-commit` rejects binary extensions and large binary files.
- Shell overlay: `~/.clevos/shell/` is its own repo (do not commit into the system tip by default).
