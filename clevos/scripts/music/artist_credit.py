"""Normalize artist credits copied from YouTube Music.

YouTube often repeats the same name in the artist list, so a credit arrives as
"Nobuo Uematsu, Nobuo Uematsu, Nobuo Uematsu". Topic channels also append
" - Topic". Keep the first spelling of each name, in order.
"""
from __future__ import annotations


def dedupe_artist(value: str | None) -> str:
    parts: list[str] = []
    seen: set[str] = set()
    for raw in (value or "").split(","):
        name = raw.strip()
        if name.endswith(" - Topic"):
            name = name[: -len(" - Topic")].strip()
        if not name:
            continue
        key = name.casefold()
        if key in seen:
            continue
        seen.add(key)
        parts.append(name)
    return ", ".join(parts)
