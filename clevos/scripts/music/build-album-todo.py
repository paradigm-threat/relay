#!/usr/bin/env python3
"""Build album-todo.md from library/merged (ari + robobrow).

Groups missing-local tracks by album, ranked by highest-priority playlist.
Filter with --labels ari,robobrow (default both).
"""
from __future__ import annotations

import argparse
import sys
from collections import Counter, defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from artist_credit import dedupe_artist
from merged_ytm import MERGED, load_merged, tracks_by_id, video_playlist_map

REPO = Path("/home/ari/dev/relay/clevos-music")
OUT = Path.home() / ".local/share/clevos/music/album-todo.md"

# Highest priority first (ari playlists). Robobrow playlists follow.
PRIORITY = [
    "Thumbs",
    "Casual",
    "Ambient",
    "Sleep",
    "Biking",
]


def priority_rank(playlist: str) -> int:
    try:
        return PRIORITY.index(playlist)
    except ValueError:
        # robobrow / other playlists after the named ari set
        return 100 + (0 if playlist else 999)


def local_youtube_ids(repo: Path) -> set[str]:
    data = repo / "data"
    out: set[str] = set()
    if not data.is_dir():
        return out
    for child in data.iterdir():
        meta = child / "meta.yaml"
        if not meta.is_file():
            continue
        yt = ""
        avail = ""
        for line in meta.read_text(encoding="utf-8", errors="replace").splitlines():
            if line.startswith("youtube_id:"):
                yt = line.split(":", 1)[1].strip().strip('"')
            elif line.startswith("availability:"):
                avail = line.split(":", 1)[1].strip().strip('"')
        if yt and avail in ("local", "bunny", "mirror"):
            out.add(yt)
    return out


def artists_str(track: dict) -> str:
    names = []
    for a in track.get("artists") or []:
        if isinstance(a, dict) and a.get("name"):
            names.append(str(a["name"]))
    return dedupe_artist(", ".join(names))


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--merged", type=Path, default=MERGED)
    ap.add_argument("--labels", default="ari,robobrow")
    ap.add_argument("--out", type=Path, default=OUT)
    ap.add_argument("--repo", type=Path, default=REPO)
    args = ap.parse_args()
    labels = [x.strip() for x in args.labels.split(",") if x.strip()]
    data = load_merged(args.merged, labels=labels)
    pl_map = video_playlist_map(data["playlist_items"])
    track_map = tracks_by_id(data["tracks"])
    local = local_youtube_ids(args.repo)

    # album key -> missing track infos
    albums: dict[str, dict] = {}
    no_album = 0
    missing = 0
    for vid, titles in pl_map.items():
        if vid in local:
            continue
        missing += 1
        track = track_map.get(vid) or {}
        album = (track.get("album") or "").strip()
        if not album:
            no_album += 1
            continue
        artist = artists_str(track)
        title = (track.get("title") or "").strip() or vid
        best_pl = min(titles, key=priority_rank) if titles else ""
        key = album.lower()
        rec = albums.get(key)
        if not rec:
            rec = {
                "album": album,
                "artist": artist,
                "tracks": [],
                "playlists": set(),
                "best_playlist": best_pl,
                "best_rank": priority_rank(best_pl),
                "labels": set(),
            }
            albums[key] = rec
        rec["tracks"].append(title)
        rec["playlists"].update(titles)
        if track.get("accountLabels"):
            rec["labels"].update(track.get("accountLabels") or [])
        rank = priority_rank(best_pl)
        if rank < rec["best_rank"]:
            rec["best_rank"] = rank
            rec["best_playlist"] = best_pl
        if artist and not rec["artist"]:
            rec["artist"] = artist

    ordered = sorted(
        albums.values(),
        key=lambda r: (r["best_rank"], -len(r["tracks"]), r["album"].lower()),
    )

    by_priority: dict[str, list] = defaultdict(list)
    for rec in ordered:
        by_priority[rec["best_playlist"] or "Other"].append(rec)

    lines = [
        "# Album todo — complete the local collection",
        "",
        "Built from `ytm-metadata-export/library/merged` "
        f"(labels={','.join(labels)}). Local = catalog availability local|bunny|mirror.",
        "",
        "## Priority order",
        "",
    ]
    for i, name in enumerate(PRIORITY, 1):
        lines.append(f"{i}. **{name}**")
    lines += [
        f"{len(PRIORITY) + 1}. **Other / robobrow playlists** (after the ari set)",
        "",
        "## Summary",
        "",
        f"- Unique playlist videos missing locally: **{missing}**",
        f"- Named albums to locate: **{len(ordered)}**",
        f"- Missing tracks with no album tag: **{no_album}**",
        f"- Filter labels: `{', '.join(labels)}`",
        "",
        "---",
        "",
    ]
    section = 0
    for plist in list(PRIORITY) + sorted(k for k in by_priority if k not in PRIORITY):
        rows = by_priority.get(plist) or []
        if not rows:
            continue
        section += 1
        lines.append(f"## {section}. From {plist}")
        lines.append("")
        for i, rec in enumerate(rows, 1):
            labs = ", ".join(sorted(rec["labels"])) or "?"
            lines.append(f"### {i}. {rec['album']}")
            lines.append("")
            lines.append(f"- Artist: {rec['artist'] or 'Unknown'}")
            lines.append(f"- Best playlist: **{rec['best_playlist'] or plist}** ({len(rec['tracks'])} missing)")
            lines.append(f"- Account labels: `{labs}`")
            lines.append(f"- Total missing tracks listed: **{len(rec['tracks'])}**")
            lines.append("- Tracks:")
            for t in rec["tracks"][:40]:
                lines.append(f"  - {t}")
            if len(rec["tracks"]) > 40:
                lines.append(f"  - … +{len(rec['tracks']) - 40} more")
            lines.append("")

    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"wrote {args.out} albums={len(ordered)} missing_videos={missing}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
