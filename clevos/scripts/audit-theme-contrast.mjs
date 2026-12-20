#!/usr/bin/env node
// WCAG AA audit of the colour pairs the music UI (<ct-music>, library sheet) draws, for every theme
// pack in tips/clevos-home/assets/themes/ in both schemes, plus the kit defaults (no pack).
//
// Values resolve the way the browser does: kit tokens (components/music/music-theme.css) under the
// pack's own declarations, var() resolved on that merged set, then the music-scoped overrides at the
// end of music-theme.css ("[data-ct-theme=…] ct-music { … }") on top.
//
//   node scripts/audit-theme-contrast.mjs            # table of failures, exit 1 if any
//   node scripts/audit-theme-contrast.mjs --all      # every pair
//   node scripts/audit-theme-contrast.mjs --suggest  # override CSS for each failure
//   node scripts/audit-theme-contrast.mjs --json
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const ASSETS = join(ROOT, "tips/clevos-home/assets");
const THEME_CSS = join(ASSETS, "components/music/music-theme.css");
const PACKS_DIR = join(ASSETS, "themes");
const args = new Set(process.argv.slice(2));

/** [fg, bg, min, what]: text 4.5:1, UI boundaries / indicators 3:1. */
const PAIRS = [
  ["--ct-content-primary", "--ct-surface-panel", 4.5, "bar title / list text"],
  ["--ct-content-secondary", "--ct-surface-panel", 4.5, "artist, time, sub lines"],
  ["--ct-content-primary", "--ct-surface-app", 4.5, "sheet text on app canvas"],
  ["--ct-content-secondary", "--ct-surface-app", 4.5, "sheet sub text on app canvas"],
  ["--ct-content-disabled", "--ct-surface-panel", 4.5, "disabled download reason"],
  ["--ct-action-primary-fg", "--ct-action-primary", 4.5, "play button, selected tabs"],
  ["--ct-selection-text", "--ct-selection-fill", 4.5, "active queue row, pressed toggles"],
  ["--ct-surface-popup-fg", "--ct-surface-popup", 4.5, "More popover"],
  ["--ct-music-offline-fg", "--ct-music-offline-bg", 4.5, "offline banner"],
  ["--ct-status-danger-fg", "--ct-surface-panel", 4.5, "playback error text"],
  ["--ct-progress-fill", "--ct-progress-track", 3, "seek / volume fill"],
  ["--ct-line-control", "--ct-surface-panel", 3, "tab and button outlines"],
  ["--ct-focus-ring", "--ct-surface-panel", 3, "focus ring"],
  ["--ct-action-primary", "--ct-surface-panel", 3, "play button / selected tab fill"],
  ["--ct-online", "--ct-surface-panel", 3, "#clevos-music connected dot"],
  ["--ct-spectrum-bar", "--ct-surface-panel", 3, "spectrum bars"],
];

/** `{ … }` bodies with their selectors, nested @media blocks skipped. */
function blocks(css) {
  const out = [];
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, "");
  let depth = 0;
  let start = 0;
  let sel = "";
  for (let i = 0; i < clean.length; i++) {
    const c = clean[i];
    if (c === "{") {
      if (depth === 0) sel = clean.slice(start, i).trim();
      depth++;
      if (depth === 1) start = i + 1;
    } else if (c === "}") {
      depth--;
      if (depth === 0) {
        if (!sel.startsWith("@")) out.push({ sel, body: clean.slice(start, i) });
        start = i + 1;
      }
    }
  }
  return out;
}

function decls(body) {
  const vars = {};
  for (const m of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) vars[m[1]] = m[2].trim();
  return vars;
}

function resolve(value, vars, depth = 0) {
  if (depth > 20) return value;
  return value.replace(/var\(\s*(--[\w-]+)\s*(?:,\s*([^()]*(?:\([^()]*\))?[^()]*))?\)/g, (_, name, fb) => {
    if (vars[name] != null) return resolve(vars[name], vars, depth + 1);
    return fb != null ? resolve(fb.trim(), vars, depth + 1) : "";
  });
}

function parseColor(s) {
  s = String(s || "").trim().toLowerCase();
  let m = /^#([0-9a-f]{3,8})$/.exec(s);
  if (m) {
    let h = m[1];
    if (h.length === 3 || h.length === 4) h = h.split("").map((c) => c + c).join("");
    const n = (i) => parseInt(h.slice(i, i + 2), 16);
    return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? n(6) / 255 : 1 };
  }
  m = /^rgba?\(\s*([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/.exec(s);
  if (m) {
    const a = m[4] == null ? 1 : m[4].endsWith("%") ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
    return { r: +m[1], g: +m[2], b: +m[3], a };
  }
  if (s === "white") return { r: 255, g: 255, b: 255, a: 1 };
  if (s === "black") return { r: 0, g: 0, b: 0, a: 1 };
  return null;
}

function over(top, under) {
  const a = top.a;
  return { r: top.r * a + under.r * (1 - a), g: top.g * a + under.g * (1 - a), b: top.b * a + under.b * (1 - a), a: 1 };
}

function lum(c) {
  const ch = (v) => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * ch(c.r) + 0.7152 * ch(c.g) + 0.0722 * ch(c.b);
}

function ratio(a, b) {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const hex = (c) => "#" + [c.r, c.g, c.b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");

/** Nearest colour along the fg→black or fg→white line that meets `min` against bg. */
function suggest(fg, bg, min) {
  const towards = lum(bg) > 0.18 ? { r: 0, g: 0, b: 0 } : { r: 255, g: 255, b: 255 };
  for (let t = 0; t <= 1.0001; t += 0.02) {
    const c = { r: fg.r + (towards.r - fg.r) * t, g: fg.g + (towards.g - fg.g) * t, b: fg.b + (towards.b - fg.b) * t, a: 1 };
    if (ratio(c, bg) >= min + 0.05) return hex(c);
  }
  return hex(towards);
}

// Kit defaults and music-scoped overrides from music-theme.css.
const kit = { light: {}, dark: {} };
const overrides = {};
for (const b of blocks(readFileSync(THEME_CSS, "utf8"))) {
  const pack = /\[data-ct-theme="([\w-]+)"\]/.exec(b.sel);
  if (pack && /ct-music/.test(b.sel)) {
    const scheme = /\[data-theme="dark"\]/.test(b.sel) && !/:not\(\[data-theme="dark"\]\)/.test(b.sel) ? "dark" : "light";
    overrides[pack[1]] = overrides[pack[1]] || { light: {}, dark: {} };
    Object.assign(overrides[pack[1]][scheme], decls(b.body));
  } else if (/\[data-theme="dark"\]/.test(b.sel)) Object.assign(kit.dark, decls(b.body));
  else if (/\[data-theme="light"\]/.test(b.sel)) Object.assign(kit.light, decls(b.body));
}

const packs = [{ id: "(kit default)", light: {}, dark: {} }];
for (const f of readdirSync(PACKS_DIR).filter((n) => n.endsWith(".css") && !/^(styles|fonts)\.css$/.test(n)).sort()) {
  const p = { id: f.replace(/\.css$/, ""), light: {}, dark: {} };
  for (const b of blocks(readFileSync(join(PACKS_DIR, f), "utf8"))) {
    if (!/data-ct-theme=/.test(b.sel)) continue;
    Object.assign(/\[data-theme="dark"\]/.test(b.sel) ? p.dark : p.light, decls(b.body));
  }
  packs.push(p);
}

const rows = [];
for (const p of packs) {
  for (const scheme of ["light", "dark"]) {
    const vars = { ...kit[scheme], ...p[scheme] };
    const resolved = {};
    for (const k of Object.keys(vars)) resolved[k] = resolve(vars[k], vars);
    const ov = (overrides[p.id] || {})[scheme] || {};
    for (const k of Object.keys(ov)) resolved[k] = resolve(ov[k], resolved);
    const canvas = parseColor(resolved["--ct-surface-app"]) || { r: 0, g: 0, b: 0, a: 1 };
    for (const [fgName, bgName, min, what] of PAIRS) {
      let bg = parseColor(resolved[bgName]);
      let fg = parseColor(resolved[fgName]);
      if (!bg || !fg) {
        rows.push({ pack: p.id, scheme, fg: fgName, bg: bgName, min, what, ratio: null, ok: false, note: "unparsed: " + (!fg ? resolved[fgName] : resolved[bgName]) });
        continue;
      }
      if (bg.a < 1) bg = over(bg, canvas);
      if (fg.a < 1) fg = over(fg, bg);
      const r = ratio(fg, bg);
      const row = { pack: p.id, scheme, fg: fgName, bg: bgName, min, what, fgHex: hex(fg), bgHex: hex(bg), ratio: Math.round(r * 100) / 100, ok: r >= min };
      if (!row.ok) row.fix = suggest(fg, bg, min);
      rows.push(row);
    }
  }
}

const fails = rows.filter((r) => !r.ok);
if (args.has("--json")) {
  console.log(JSON.stringify(args.has("--all") ? rows : fails, null, 2));
} else if (args.has("--suggest")) {
  const by = {};
  for (const r of fails.filter((f) => f.fix && f.pack !== "(kit default)")) {
    const key = r.pack + "|" + r.scheme;
    (by[key] = by[key] || {})[r.fg] = r.fix;
  }
  for (const key of Object.keys(by).sort()) {
    const [pack, scheme] = key.split("|");
    const sel = scheme === "dark" ? `[data-ct-theme="${pack}"][data-theme="dark"] ct-music` : `[data-ct-theme="${pack}"]:not([data-theme="dark"]) ct-music`;
    console.log(sel + " {");
    for (const [k, v] of Object.entries(by[key])) console.log(`  ${k}: ${v};`);
    console.log("}");
  }
} else {
  for (const r of args.has("--all") ? rows : fails) {
    const ratioText = r.ratio == null ? r.note : `${r.ratio.toFixed(2)}:1 (min ${r.min})`;
    console.log(`${r.ok ? "ok  " : "FAIL"} ${r.pack.padEnd(20)} ${r.scheme.padEnd(5)} ${r.fg} on ${r.bg}  ${ratioText}  ${r.fgHex || ""}/${r.bgHex || ""}  ${r.what}`);
  }
  console.log(`${packs.length} themes x 2 schemes, ${PAIRS.length} pairs: ${rows.length - fails.length} pass, ${fails.length} fail`);
}
process.exit(fails.length ? 1 : 0);
