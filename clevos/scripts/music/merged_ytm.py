#!/usr/bin/env python3
"""Load the shared YTM merge under ytm-metadata-export/library/merged/.

Filter with accountLabels: robobrow | ari (or both).
"""
from __future__ import annotations

import json
from collections import defaultdict
from pathlib import Path
from typing import Iterable

MERGED = Path("/media/ari/HD/Music/ytm-metadata-export/library/merged")
LABELS = ("ari", "robobrow")


def load_jsonl(path: Path) -> list[dict]:
    if not path.is_file():
        return []
    rows: list[dict] = []
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line:
            continue
        rows.append(json.loads(line))
    return rows


def labels_of(row: dict) -> list[str]:
    labs = row.get("accountLabels")
    if isinstance(labs, list) and labs:
        return [str(x) for x in labs if x]
    if row.get("accountLabel"):
        return [str(row["accountLabel"])]
    accounts = row.get("accounts") or []
    out: list[str] = []
    for acct in accounts:
        if isinstance(acct, dict) and acct.get("label"):
            out.append(str(acct["label"]))
    return out


def matches_filter(row: dict, want: Iterable[str] | None) -> bool:
    if not want:
        return True
    wanted = {w.strip() for w in want if w and w.strip()}
    if not wanted:
        return True
    have = set(labels_of(row))
    return bool(have & wanted)


def load_merged(
    merged: Path = MERGED,
    labels: Iterable[str] | None = None,
) -> dict:
    """Return tracks/playlists/items/uploads filtered by accountLabels."""
    want = list(labels) if labels is not None else list(LABELS)
    tracks = [r for r in load_jsonl(merged / "tracks.jsonl") if matches_filter(r, want)]
    playlists = [r for r in load_jsonl(merged / "playlists.jsonl") if matches_filter(r, want)]
    items = [r for r in load_jsonl(merged / "playlist_items.jsonl") if matches_filter(r, want)]
    uploads = [r for r in load_jsonl(merged / "uploads.jsonl") if matches_filter(r, want)]
    summary = {}
    summary_path = merged / "summary.json"
    if summary_path.is_file():
        summary = json.loads(summary_path.read_text(encoding="utf-8"))
    return {
        "merged": merged,
        "labels": want,
        "tracks": tracks,
        "playlists": playlists,
        "playlist_items": items,
        "uploads": uploads,
        "summary": summary,
    }


def video_playlist_map(items: list[dict]) -> dict[str, list[str]]:
    """videoId -> ordered unique playlist titles."""
    by_vid: dict[str, list[str]] = defaultdict(list)
    seen: dict[str, set[str]] = defaultdict(set)
    for row in items:
        vid = (row.get("videoId") or "").strip()
        title = (row.get("playlistTitle") or "").strip()
        if not vid or not title:
            continue
        if title not in seen[vid]:
            seen[vid].add(title)
            by_vid[vid].append(title)
    return dict(by_vid)


def video_account_labels(tracks: list[dict], items: list[dict]) -> dict[str, list[str]]:
    """videoId -> sorted unique account labels."""
    out: dict[str, set[str]] = defaultdict(set)
    for row in tracks:
        vid = (row.get("videoId") or "").strip()
        if not vid:
            continue
        out[vid].update(labels_of(row))
    for row in items:
        vid = (row.get("videoId") or "").strip()
        if not vid:
            continue
        out[vid].update(labels_of(row))
    return {vid: sorted(labs) for vid, labs in out.items() if labs}


def tracks_by_id(tracks: list[dict]) -> dict[str, dict]:
    return {(t.get("videoId") or "").strip(): t for t in tracks if (t.get("videoId") or "").strip()}


def format_labels(labs: list[str]) -> str:
    return " | ".join(labs)


def format_playlists(titles: list[str]) -> str:
    return " | ".join(titles)
