# Assets

- **`ux-kit/`** — clevos UX kit (tokens, SVG icons, app tiles, brand, wallpapers SVG, specs). Served at `/assets/ux-kit/*` on the park tip. Tip `.gitignore` still excludes `*.png`/`*.jpg`; those raster files live in `web/assets/ux-kit/` for local/Vercel.
- Other binaries: prefer `scripts/ipfs-add-asset.sh` → `*.ipfs.json` CID pointers. See [`docs/IPFS.md`](../../../docs/IPFS.md).
