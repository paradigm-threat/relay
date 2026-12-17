#!/usr/bin/env python3
"""Resolve clevos-movies meta paths from tip mirrors.yaml.

meta.path is always relative to Public/Videos. Hosts live only in mirrors.yaml.

  movies_paths.py --repo /path/to/clevos-movies smb "General Movies/Foo.mp4"
  movies_paths.py --repo … local "General Movies/Foo.mp4"
  movies_paths.py --repo … urls   # print all nas origins
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path
from urllib.parse import quote

DEFAULT_REPO = Path("/home/ari/dev/relay/clevos-movies")


def load_list_origins(mirrors: Path) -> dict[str, list[str]]:
    """Same shape as music build-browse-index.load_mirror_origins."""
    origins: dict[str, list[str]] = {}
    if not mirrors.is_file():
        return origins
    current = None
    for line in mirrors.read_text(encoding="utf-8").splitlines():
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        if not line.startswith((" ", "\t")):
            key, _, value = line.partition(":")
            current = key.strip() if not value.strip() else None
            if current:
                origins[current] = []
        elif current and line.strip().startswith("- "):
            origins[current].append(line.strip()[2:].strip().strip("\"'").rstrip("/\\"))
    return origins


def join_url(origin: str, rel: str) -> str:
    rel = rel.replace("\\", "/").lstrip("/")
    if origin.startswith("smb://") or origin.startswith("http://") or origin.startswith("https://"):
        return origin.rstrip("/") + "/" + quote(rel, safe="/")
    if origin.startswith("\\\\") or (len(origin) > 2 and origin[1] == ":"):
        # UNC or drive path
        return origin.rstrip("\\/") + "\\" + rel.replace("/", "\\")
    return str(Path(origin) / rel)


def smb_urls(repo: Path, rel: str) -> list[str]:
    origins = load_list_origins(repo / "mirrors.yaml")
    return [join_url(h, rel) for h in origins.get("nas", [])]


def windows_paths(repo: Path, rel: str) -> list[str]:
    origins = load_list_origins(repo / "mirrors.yaml")
    return [join_url(h, rel) for h in origins.get("windows", [])]


def local_paths(repo: Path, rel: str) -> list[Path]:
    origins = load_list_origins(repo / "mirrors.yaml")
    out: list[Path] = []
    for root in origins.get("local_mounts", []) + origins.get("on_nas", []):
        out.append(Path(root) / rel.replace("\\", "/"))
    return out


def first_existing_local(repo: Path, rel: str) -> Path | None:
    for p in local_paths(repo, rel):
        if p.is_file():
            return p
    return None


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--repo", type=Path, default=DEFAULT_REPO)
    ap.add_argument("mode", choices=["smb", "windows", "local", "urls", "existing"])
    ap.add_argument("relpath", nargs="?", default="")
    args = ap.parse_args()
    repo = args.repo.resolve()
    if args.mode == "urls":
        for h in load_list_origins(repo / "mirrors.yaml").get("nas", []):
            print(h)
        return 0
    rel = args.relpath
    if not rel:
        print("relpath required", file=sys.stderr)
        return 2
    if args.mode == "smb":
        for u in smb_urls(repo, rel):
            print(u)
    elif args.mode == "windows":
        for u in windows_paths(repo, rel):
            print(u)
    elif args.mode == "local":
        for p in local_paths(repo, rel):
            print(p)
    elif args.mode == "existing":
        hit = first_existing_local(repo, rel)
        if hit is None:
            print("not mounted / missing", file=sys.stderr)
            return 1
        print(hit)
    return 0


if __name__ == "__main__":
    sys.exit(main())
