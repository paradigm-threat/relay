# ClevOS Movies Library

Thin Relay tip **`clevos-movies`**: plaintext `data/<key>/meta.yaml` only. Video bytes stay on NobiServ or local HD — never in git.

## Separation from Flashback

| Tip | Role |
|-----|------|
| **`fan-edits`** (Flashback Repository) | Fan edits / theater site (flashbackrepository.org). The clevos-home **Movies** tile still opens this tip. |
| **`clevos-movies`** | Full NAS feature-film catalog for search / indexing. |

Do not merge FanEdits into `clevos-movies`. The importer skips `FanEdits`, `TV`, `Youtube`, extras, and samples.

## Libraries scanned

Same set as `Videos/Movies/Playlists/generate_movie_playlists.py`:

- General Movies
- Horror and SciFi
- Other Movies
- Kids Movies
- Christmas
- Anime

## Dedup

Normalized title + year (`norm_key`); largest file wins. Re-import updates existing metas in place (stable storage keys).

## Paths

| Item | Path |
|------|------|
| Tip checkout | `/home/ari/dev/relay/clevos-movies` |
| NAS root | `smb://nobiserv.local/public/Videos` (GVFS or CIFS) |
| Import script | `clevos/scripts/movies/import-nas-movies.py` |
| M3U fallback | `/media/ari/HD/Videos/Movies/Playlists/All Movies.m3u` |

## meta.yaml

Permanent address: `clevos-movies:<id>`.

```yaml
id: 1
title: "Die Hard"
year: 1988
content_kind: movie
availability: mirror   # or local when the file exists under /media/ari/HD/Videos
shelf: nas
source: nas
library: "General Movies"
collection: "…"
path: "General Movies/…/….mp4"   # relative to Videos/
playlists: "General Movies|Action"
bytes: 1234567890
```

## Refresh

```bash
# Prefer live NAS (gio mount smb://nobiserv.local/public if needed)
python3 clevos/scripts/movies/import-nas-movies.py

# Or force HD playlist seed
python3 clevos/scripts/movies/import-nas-movies.py --m3u-only
```

Then commit the tip and push forges + fleet bares (chown `relay:relay` after root push).
