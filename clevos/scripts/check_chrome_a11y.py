#!/usr/bin/env python3
"""Regression checks for clevos chrome accessibility.

Catches the class of bugs where status / titlebar / notepad headers use glass
(transparency / backdrop-filter / Tailwind /80) so desktop text bleeds through
and title controls fail WCAG AA contrast.

Run from repo:  python3 clevos/scripts/check_chrome_a11y.py
Exit 0 = pass.
"""

from __future__ import annotations

import argparse
import math
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]  # clevos/
WEB = ROOT / "web"
TIP = ROOT / "tips" / "clevos-home"

# Text-bearing chrome: must stay opaque over wallpaper / desktop tiles.
CHROME_SELECTORS = (
    ".cv-status",
    ".cv-taskbar",
    ".cv-dock",
    ".cv-window-bar",
    ".cv-win-titlebar",
)

TOKEN_KEYS = (
    "--cv-background",
    "--cv-surface",
    "--cv-surface-raised",
    "--cv-surface-sunken",
    "--cv-border",
    "--cv-text",
    "--cv-muted",
    "--cv-accent",
)

# (fg_token, bg_token, min_ratio, label)
CONTRAST_PAIRS = (
    ("--cv-text", "--cv-surface-raised", 4.5, "title on raised surface"),
    ("--cv-text", "--cv-surface", 4.5, "body on surface"),
    ("--cv-text", "--cv-background", 4.5, "body on background"),
    ("--cv-muted", "--cv-surface", 3.0, "muted on surface (large/UI)"),
    ("--cv-on-accent", "--cv-accent", 4.5, "label on accent button"),
)

GLASS_BG = re.compile(
    r"background\s*:[^;]*("
    r"transparent"
    r"|color-mix\s*\([^;]*transparent"
    r"|rgba?\s*\([^)]*,\s*0(?:\.0+)?\s*\)"
    r")",
    re.I,
)
BACKDROP = re.compile(r"backdrop-filter\s*:", re.I)
TAILWIND_HEADER_OPACITY = re.compile(
    r"className\s*=\s*[\"'][^\"']*\bcv-status\b[^\"']*\bbg-[a-z0-9-]+/\d{1,3}\b",
    re.I,
)
HEX = re.compile(r"#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b")


def rel_lum(rgb: tuple[int, int, int]) -> float:
    def chan(c: int) -> float:
        x = c / 255.0
        return x / 12.92 if x <= 0.03928 else ((x + 0.055) / 1.055) ** 2.4

    r, g, b = rgb
    return 0.2126 * chan(r) + 0.7152 * chan(g) + 0.0722 * chan(b)


def contrast_ratio(a: tuple[int, int, int], b: tuple[int, int, int]) -> float:
    l1, l2 = rel_lum(a), rel_lum(b)
    lighter, darker = max(l1, l2), min(l1, l2)
    return (lighter + 0.05) / (darker + 0.05)


def parse_hex(h: str) -> tuple[int, int, int]:
    s = h[1:] if h.startswith("#") else h
    if len(s) == 3:
        s = "".join(ch * 2 for ch in s)
    if len(s) == 8:
        s = s[2:]  # drop alpha
    if len(s) != 6:
        raise ValueError(f"bad hex {h}")
    return int(s[0:2], 16), int(s[2:4], 16), int(s[4:6], 16)


def extract_block(css: str, selector: str) -> str | None:
    """Return the first top-level rule body for selector (best-effort, no full CSS parse)."""
    # Find a rule whose selector list contains `selector` as a whole token.
    for m in re.finditer(r"([^{}]+)\{", css):
        sel_list = m.group(1)
        parts = [p.strip() for p in sel_list.split(",")]
        if selector not in parts:
            continue
        start = m.end() - 1  # at '{'
        depth = 0
        for i, ch in enumerate(css[start:], start):
            if ch == "{":
                depth += 1
            elif ch == "}":
                depth -= 1
                if depth == 0:
                    return css[start + 1 : i]
    return None


def parse_css_vars(css: str) -> dict[str, str]:
    out: dict[str, str] = {}
    for m in re.finditer(r"(--cv-[a-z0-9-]+)\s*:\s*([^;]+);", css, re.I):
        out[m.group(1)] = m.group(2).strip()
    return out


def theme_var_map(css: str) -> dict[str, dict[str, str]]:
    """Pull --cv-* from :root defaults, [data-theme=dark], [data-theme=light]."""
    themes: dict[str, dict[str, str]] = {"default": {}, "dark": {}, "light": {}}
    # Split on theme selectors (coarse).
    parts = re.split(
        r"(:root\b[^{]*\{|\[data-theme=[\"']dark[\"']\][^{]*\{|:root\[data-theme=[\"']dark[\"']\][^{]*\{|"
        r"\[data-theme=[\"']light[\"']\][^{]*\{|:root\[data-theme=[\"']light[\"']\][^{]*\{)",
        css,
    )
    # Simpler: scan whole file; last wins per key within dark/light blocks via line context.
    current = "default"
    for line in css.splitlines():
        if re.search(r"data-theme\s*=\s*[\"']dark[\"']", line) or (
            "prefers-color-scheme: dark" in line
        ):
            current = "dark"
        elif re.search(r"data-theme\s*=\s*[\"']light[\"']", line):
            current = "light"
        elif line.strip().startswith(":root") and "data-theme" not in line:
            current = "default"
        for m in re.finditer(r"(--cv-[a-z0-9-]+)\s*:\s*([^;]+);", line, re.I):
            themes[current][m.group(1)] = m.group(2).strip()
    # Prefer explicit theme maps; fill from default.
    for name in ("dark", "light"):
        merged = dict(themes["default"])
        merged.update(themes[name])
        themes[name] = merged
    return themes


def check_opaque_chrome(
    path: Path, css: str, fails: list[str], selectors: tuple[str, ...] = CHROME_SELECTORS
) -> None:
    for sel in selectors:
        block = extract_block(css, sel)
        if block is None:
            # .cv-dock shares a rule with .cv-taskbar — try combined
            if sel == ".cv-dock":
                continue
            fails.append(f"{path}: missing chrome rule for {sel}")
            continue
        if GLASS_BG.search(block):
            fails.append(
                f"{path}: {sel} uses transparent/glass background — headers must be opaque"
            )
        if BACKDROP.search(block):
            fails.append(
                f"{path}: {sel} uses backdrop-filter — glass chrome hides title text"
            )
        if "background" not in block:
            fails.append(f"{path}: {sel} has no background declaration")
        elif not re.search(
            r"background\s*:\s*var\(--cv-surface(?:-raised)?(?:,\s*#[0-9a-fA-F]+)?\)",
            block,
        ) and not HEX.search(block.split("background", 1)[-1].split(";", 1)[0]):
            # Prefer solid token or hex fallback
            fails.append(
                f"{path}: {sel} background should use --cv-surface(-raised) with hex fallback"
            )


def check_status_jsx(path: Path, fails: list[str]) -> None:
    if not path.is_file():
        fails.append(f"missing {path}")
        return
    text = path.read_text(encoding="utf-8")
    if TAILWIND_HEADER_OPACITY.search(text):
        fails.append(
            f"{path}: cv-status uses Tailwind bg-*/NN opacity — use opaque bg (e.g. bg-slate-900)"
        )
    if re.search(r"\bcv-status\b[^\"']*\bopacity-\d+", text):
        fails.append(f"{path}: cv-status uses opacity-* utility")


def check_notepad_bar(path: Path, fails: list[str]) -> None:
    if not path.is_file():
        fails.append(f"missing {path}")
        return
    text = path.read_text(encoding="utf-8")
    # Embedded CSS is split across JS string literals — join quoted chunks near .bar
    if ".bar{" not in text and ".bar {" not in text:
        fails.append(f"{path}: missing .bar CSS in notepad element")
        return
    # Reconstruct a window of concatenated string literals
    idx = text.find(".bar{")
    if idx < 0:
        idx = text.find(".bar {")
    window = text[max(0, idx - 20) : idx + 500]
    chunks = re.findall(r"'([^']*)'", window)
    bar = "".join(chunks)
    if ".bar{" not in bar and ".bar {" not in bar:
        # fallback: raw window
        bar = window
    if "transparent" in bar or "color-mix" in bar or "backdrop-filter" in bar:
        fails.append(f"{path}: notepad .bar must be opaque (no glass)")
    if "background:var(--cv-surface-raised" not in bar and not re.search(
        r"background:\s*#[0-9a-fA-F]{3,8}", bar
    ):
        fails.append(
            f"{path}: notepad .bar should use --cv-surface-raised (or solid hex)"
        )


def check_token_bridge(paths: list[Path], fails: list[str]) -> dict[str, dict[str, str]]:
    merged_themes: dict[str, dict[str, str]] = {"dark": {}, "light": {}}
    found_any = False
    for path in paths:
        if not path.is_file():
            fails.append(f"missing token/shell CSS: {path}")
            continue
        found_any = True
        text = path.read_text(encoding="utf-8")
        themes = theme_var_map(text)
        for name in ("dark", "light"):
            for k, v in themes[name].items():
                if k.startswith("--cv-"):
                    merged_themes[name][k] = v
        # Shell must ship defaults even when tokens.css is dropped by tip embed.
        if path.name == "clevos-shell.css":
            if "Default opaque chrome tokens" not in text:
                fails.append(
                    f"{path}: missing baked-in opaque --cv-* defaults block "
                    "(tip embed often omits tokens.css)"
                )
            for key in TOKEN_KEYS:
                if key not in themes["default"] and key not in themes["dark"]:
                    fails.append(f"{path}: default theme missing {key}")
    if not found_any:
        fails.append("no token/shell CSS files found")
    return merged_themes


def check_contrast(themes: dict[str, dict[str, str]], fails: list[str]) -> None:
    for theme_name in ("dark", "light"):
        vars_map = themes.get(theme_name) or {}
        for fg_k, bg_k, min_r, label in CONTRAST_PAIRS:
            fg_s, bg_s = vars_map.get(fg_k), vars_map.get(bg_k)
            if not fg_s or not bg_s:
                fails.append(
                    f"contrast[{theme_name}]: missing {fg_k} or {bg_k} for {label}"
                )
                continue
            fg_m, bg_m = HEX.search(fg_s), HEX.search(bg_s)
            if not fg_m or not bg_m:
                fails.append(
                    f"contrast[{theme_name}]: expected hex for {label} "
                    f"({fg_k}={fg_s!r}, {bg_k}={bg_s!r})"
                )
                continue
            try:
                ratio = contrast_ratio(parse_hex("#" + fg_m.group(1)), parse_hex("#" + bg_m.group(1)))
            except ValueError as e:
                fails.append(f"contrast[{theme_name}]: {label}: {e}")
                continue
            if ratio + 1e-9 < min_r:
                fails.append(
                    f"contrast[{theme_name}]: {label} ratio {ratio:.2f} < {min_r} "
                    f"({fg_k} on {bg_k})"
                )


def check_no_app_iframes(fails: list[str]) -> None:
    """Console/Chat must mount CleverTreeRoom — never iframe clevertree.chat."""
    hosts = (
        TIP / "console/index.html",
        TIP / "si-chat/index.html",
        WEB / "console/index.html",
        WEB / "si-chat/index.html",
        WEB / "chat/index.html",
    )
    for path in hosts:
        if not path.is_file():
            fails.append(f"missing host {path}")
            continue
        text = path.read_text(encoding="utf-8")
        lower = text.lower()
        if path.parent.name == "chat":
            if "<iframe" in lower or "chat-frame" in text:
                fails.append(f"{path}: legacy /chat/ must not iframe clevertree.chat")
            continue
        if "<iframe" in lower or "chat-frame" in text:
            fails.append(f"{path}: app host must not use <iframe> / chat-frame")
        if 'src="https://clevertree.chat/' in text or "src='https://clevertree.chat/" in text:
            fails.append(f"{path}: must not hard-code marketing site iframe src")
        if path.parent.name in ("console", "si-chat"):
            if "clevos-room-mount" not in text or "room-root" not in text:
                fails.append(f"{path}: expected #room-root + clevos-room-mount")
            if "topic-rail" not in text or "mountWithTopics" not in text:
                fails.append(f"{path}: expected #topic-rail + mountWithTopics")
            if "clevos-topics.js" not in text:
                fails.append(f"{path}: expected clevos-topics.js script")

    wm = TIP / "assets/clevos-wm.js"
    if wm.is_file():
        wm_text = wm.read_text(encoding="utf-8")
        if "<iframe" in wm_text:
            fails.append(f"{wm}: WM must not create <iframe> elements")
        if "clevosAppMounts" not in wm_text:
            fails.append(f"{wm}: WM must call clevosAppMounts.mount")
    room = TIP / "assets/clevertree-room/clevertree-room.js"
    if not room.is_file():
        fails.append(
            f"missing vendored room UI {room} — run scripts/sync-clevertree-room.sh"
        )
    mounts = TIP / "assets/clevos-app-mounts.js"
    if mounts.is_file():
        mt = mounts.read_text(encoding="utf-8")
        if "mountWithTopics" not in mt or "wm-topic-rail" not in mt:
            fails.append(f"{mounts}: WM Console/Chat mounts must use topic rail")


def check_topics(fails: list[str]) -> None:
    """Topic indexes: one IRC channel, many [[t:N]] chats (id 0 = general)."""
    import json

    specs = (
        (
            TIP / "assets/clevos-topics-console.json",
            WEB / "assets/clevos-topics-console.json",
            "#console",
            "local",
        ),
        (
            TIP / "assets/clevos-topics-fleet.json",
            WEB / "assets/clevos-topics-fleet.json",
            "#clevos-fleet",
            "fleet",
        ),
    )
    for tip_p, web_p, channel, bus in specs:
        for path in (tip_p, web_p):
            if not path.is_file():
                fails.append(f"missing topics index {path}")
                continue
            try:
                doc = json.loads(path.read_text(encoding="utf-8"))
            except json.JSONDecodeError as e:
                fails.append(f"{path}: invalid JSON ({e})")
                continue
            if doc.get("schema") != "clevertree.chat-topics.v1":
                fails.append(f"{path}: schema must be clevertree.chat-topics.v1")
            if doc.get("irc_channel") != channel:
                fails.append(f"{path}: irc_channel must be {channel}")
            if doc.get("bus") != bus:
                fails.append(f"{path}: bus must be {bus}")
            topics = doc.get("topics")
            if not isinstance(topics, list) or not topics:
                fails.append(f"{path}: topics[] required")
                continue
            ids = []
            for t in topics:
                if not isinstance(t, dict):
                    fails.append(f"{path}: topic entry must be object")
                    continue
                for key in ("id", "slug", "title"):
                    if key not in t:
                        fails.append(f"{path}: topic missing {key}")
                if "id" in t:
                    ids.append(t["id"])
            if 0 not in ids:
                fails.append(f"{path}: topic id 0 (general) required")
            if len(ids) != len(set(ids)):
                fails.append(f"{path}: duplicate topic ids")
        if tip_p.is_file() and web_p.is_file():
            if tip_p.read_text(encoding="utf-8") != web_p.read_text(encoding="utf-8"):
                fails.append(f"parity: tip/web drift for {tip_p.name}")

    for rel in (
        "assets/clevos-topics.js",
        "assets/clevos-room-mount.js",
    ):
        tip_p, web_p = TIP / rel, WEB / rel
        if not tip_p.is_file():
            fails.append(f"missing {tip_p}")
            continue
        text = tip_p.read_text(encoding="utf-8")
        if rel.endswith("clevos-topics.js") and "clevosTopics" not in text:
            fails.append(f"{tip_p}: expected window.clevosTopics")
        if rel.endswith("clevos-room-mount.js"):
            for needle in ("mountWithTopics", "topicId", "selectTopic"):
                if needle not in text:
                    fails.append(f"{tip_p}: expected {needle}")
        if web_p.is_file() and tip_p.read_text(encoding="utf-8") != web_p.read_text(
            encoding="utf-8"
        ):
            fails.append(f"parity: tip/web drift for {rel}")


def check_tip_web_parity(fails: list[str]) -> None:
    pairs = (
        ("assets/clevos-shell.css", "assets/clevos-shell.css"),
        ("assets/clevos-wm.css", "assets/clevos-wm.css"),
        ("assets/components/notepad/clevos-notepad-element.js", "assets/components/notepad/clevos-notepad-element.js"),
        ("hooks/client/chrome/Status.jsx", "hooks/client/chrome/Status.jsx"),
        ("assets/ux-kit/tokens/tokens.css", "assets/ux-kit/tokens/tokens.css"),
    )
    for tip_rel, web_rel in pairs:
        tip_p, web_p = TIP / tip_rel, WEB / web_rel
        if not tip_p.is_file() or not web_p.is_file():
            if not tip_p.is_file():
                fails.append(f"parity: missing tip {tip_p}")
            if not web_p.is_file():
                fails.append(f"parity: missing web {web_p}")
            continue
        if tip_p.read_text(encoding="utf-8") != web_p.read_text(encoding="utf-8"):
            fails.append(
                f"parity: tip/web drift for {tip_rel} — run scripts/sync-web.sh "
                "or copy intentionally"
            )


def self_test() -> None:
    """Sanity: glass sample must be detected; solid sample must pass block check."""
    bad = ".cv-status { background: color-mix(in srgb, var(--cv-surface) 88%, transparent); backdrop-filter: blur(8px); }"
    good = ".cv-status { background: var(--cv-surface-raised, #233247); border-bottom: 1px solid #334155; }"
    bad_block = extract_block(bad, ".cv-status") or ""
    good_block = extract_block(good, ".cv-status") or ""
    assert GLASS_BG.search(bad_block), "self-test: glass bg not detected"
    assert BACKDROP.search(bad_block), "self-test: backdrop-filter not detected"
    assert not GLASS_BG.search(good_block), "self-test: solid bg flagged as glass"
    assert not BACKDROP.search(good_block), "self-test: solid flagged backdrop"
    assert contrast_ratio(parse_hex("#F1F5F9"), parse_hex("#233247")) >= 4.5
    assert math.isclose(contrast_ratio(parse_hex("#000"), parse_hex("#fff")), 21.0, rel_tol=1e-3)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument(
        "--skip-parity",
        action="store_true",
        help="Do not require tip/web file identity",
    )
    args = ap.parse_args()

    self_test()
    fails: list[str] = []

    shell_paths = [WEB / "assets/clevos-shell.css", TIP / "assets/clevos-shell.css"]
    wm_paths = [WEB / "assets/clevos-wm.css", TIP / "assets/clevos-wm.css"]
    token_paths = [
        WEB / "assets/ux-kit/tokens/tokens.css",
        TIP / "assets/ux-kit/tokens/tokens.css",
        WEB / "assets/clevos-shell.css",
    ]

    shell_sels = (
        ".cv-status",
        ".cv-taskbar",
        ".cv-dock",
        ".cv-window-bar",
    )
    wm_sels = (".cv-win-titlebar",)
    for p in shell_paths:
        if not p.is_file():
            fails.append(f"missing {p}")
            continue
        check_opaque_chrome(p, p.read_text(encoding="utf-8"), fails, shell_sels)
    for p in wm_paths:
        if not p.is_file():
            fails.append(f"missing {p}")
            continue
        check_opaque_chrome(p, p.read_text(encoding="utf-8"), fails, wm_sels)

    for p in (
        WEB / "hooks/client/chrome/Status.jsx",
        TIP / "hooks/client/chrome/Status.jsx",
    ):
        check_status_jsx(p, fails)

    for p in (
        WEB / "assets/components/notepad/clevos-notepad-element.js",
        TIP / "assets/components/notepad/clevos-notepad-element.js",
    ):
        check_notepad_bar(p, fails)

    themes = check_token_bridge(token_paths, fails)
    # Prefer tokens.css dark/light for contrast; shell defaults fill gaps.
    check_contrast(themes, fails)
    check_no_app_iframes(fails)
    check_topics(fails)

    if not args.skip_parity:
        check_tip_web_parity(fails)

    if fails:
        print(f"check_chrome_a11y: FAIL ({len(fails)})", file=sys.stderr)
        for f in fails:
            print(f"  - {f}", file=sys.stderr)
        return 1

    print(
        "check_chrome_a11y: OK "
        "(chrome opaque, token bridge, WCAG pairs, notepad .bar, "
        "no app iframes, topics indexes)"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
