# ClevOS Media — ContentDirectory contract

Device friendly name: **ClevOS Media**  
HTTP base: `http://<lan-host>:8200` (QNAP QDMS port after cutover)

## Object IDs

| ID | Container |
|----|-----------|
| `0` | Root: Music (`library`), Videos, Photos, Folders (`house`), Library |
| `house` | Folders (Public disk) |
| `house/Videos`, `house/Music`, `house/Photos` | Top folders under Public |
| `house/<relpath>` | Nested FS folder or item (each path segment percent-encoded) |
| `library` | Library (clevos-music) |
| `library/tracks` | All tracks |
| `library/artists` | Artists |
| `library/artists/<artist>` | Albums for artist |
| `library/artists/<artist>/<album>` | Tracks |
| `library/albums` | Albums |
| `library/albums/<album>` | Tracks |
| `library/genres` | Genres |
| `library/genres/<genre>` | Tracks |
| `library/playlists` | Playlists |
| `library/playlists/<name>` | Tracks |
| `library/track/<track_id>` | Item |

Object IDs use URL-safe segments (`%2F` not used; path separators stay `/`). House path segments and artist/album/genre/playlist names are percent-encoded. Browse accepts raw names, `%20` spaces, and `+` as a space when the literal `+` path is missing (Nova Video Player rewrites spaces to `+`).

## Browse

- Action: `Browse` with `BrowseDirectChildren` (and `BrowseMetadata` for a single object). `Search` matches library title/artist/album.
- Honor `StartingIndex` + `RequestedCount` (default page 50, max 1000). `RequestedCount` 0 means a max-sized page.
- House children = `readdir` of the mapped directory (skip hidden `.` names, empty folders, and media of the wrong kind under Music/Photos/Videos).
- Library children = index lookups only; skip `availability` ∉ `{local,bunny}` and `content_kind != track`.
- Browse replies echo the requested ObjectID as `parentID` so clients that rewrite spaces to `+` still attach tracks.

## `<res>` URLs (LAN only)

| Kind | URL |
|------|-----|
| House file | `http://host:8200/media/house/<relpath>` |
| Library track | `http://host:8200/media/library/<track_id>` |

Never put Bunny CDN URLs in `<res>`. The DMS resolves local file root or proxies Bunny.

## Index

Prefer `library-index.jsonl` at the tip root (from `build-library-index.py`) so NobiServ does not walk ~20k `meta.yaml` files on HDD. Fallback: walk `data/*/meta.yaml`.

## ProtocolInfo (common)

- Audio: `http-get:*:audio/mpeg:*`, `audio/mp4`, `audio/flac`, `audio/ogg`, `audio/x-wav`
- Video: `http-get:*:video/mp4:*`, `video/x-matroska`, `video/avi`, `video/x-msvideo`
- Image: `http-get:*:image/jpeg:*`, `image/png`, `image/webp`
