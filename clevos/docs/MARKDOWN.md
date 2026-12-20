# Markdown (clevos)

**Status:** Shared renderer + Notepad dual-mode landed  
**Related:** [`NATIVE_COMPONENTS.md`](NATIVE_COMPONENTS.md) · [`FINDER.md`](FINDER.md) · tip `assets/clevos-markdown.js`

## MIME / associations

| Kind | Value |
|------|-------|
| MIME | `text/markdown` (also accept `text/x-markdown`) |
| Extensions | `.md`, `.markdown` |
| Default handler | **Notepad** (`clevos.assoc.defaults['text/markdown']`) |
| Also openable as | Same text open path as `text/plain` (ticket + WM/`postMessage`) |

Pass A `clevos-associations.js` guesses `text/markdown` for `.md` / `.markdown`. Notepad and SI Preview list both plain-text and markdown MIME/extensions. Opening still goes through Pass A — do not fork open logic in Finder search.

## Shared renderer (singleton / cache)

Module: tip + `web/assets/clevos-markdown.js` → global **`window.clevosMarkdown`**.

| Rule | Why |
|------|-----|
| Script loads **once** per document | Browser caches the module; IIFE no-ops if already installed |
| `getEngine()` / `createEngine()` return the **same** cached engine | Avoid re-lexing setup per window open |
| Hosts call `render` / `renderInto` on that engine | Preview updates DOM in place — **no remount** of the MD engine on keystrokes |
| Live preview must **debounce** (~160ms via `previewDebounceMs` / `createDebouncedRenderer`) | Typing must not re-parse every input event |

Other tips should consume `clevosMarkdown` the same way (include the script once in the tip shell or page). Do not copy a second parser into Chat/Finder.

```js
// Prefer:
const eng = clevosMarkdown.getEngine()
eng.renderInto(previewEl, source)

// Avoid:
// new MarkdownEngine() per open / per keystroke
// re-inserting <script src="clevos-markdown.js"> for each preview
```

## Notepad dual-mode UX

For markdown files (MIME or extension):

| Control | Behavior |
|---------|----------|
| **Source** | Plain-text textarea only (edit mode) |
| **Split** | Source + rendered preview (default when opening `.md`) |
| **Preview** | Rendered view only; click a block jumps to source line (switches to split) |

Plain `.txt` keeps source-only chrome (no MD toggles).

## Line ↔ DOM map (future editor standard)

Rendered **block** elements carry source anchors so a later WYSIWYG / synced editor can map caret ↔ preview without re-parsing ad hoc.

| Attribute | Meaning |
|-----------|---------|
| `data-source-line` | **1-based** start line of the block in the markdown source |
| `data-source-line-end` | Optional 1-based end line (inclusive) when the block spans lines |

API (`clevosMarkdown.lineMap`):

| Method | Role |
|--------|------|
| `lineForElement(el)` | Walk to nearest `[data-source-line]` → `{ line, endLine, element }` |
| `elementForLine(root, line)` | Best block covering `line` under `root` |

`render()` also returns `{ html, blocks: [{ tag, line, endLine }], lineCount }` for hosts that want a map without querying the DOM.

**Future editor hooks (minimal now):**

1. Preview click → `lineForElement` → set textarea selection (shipped in Notepad).
2. Caret move → `elementForLine` → highlight preview block (shipped light `.md-hl`).
3. Later: contenteditable or ProseMirror schema that preserves the same attrs; scroll-sync using block tops; collaborative cursors keyed by `data-source-line`.

Lines are **1-based** (editor style). Inline tokens are not individually anchored yet — only block containers (`p`, `h1–h6`, `ul`/`ol`/`li`, `pre`, `blockquote`, `hr`).

## Files

| Path | Role |
|------|------|
| `tips/clevos-home/assets/clevos-markdown.js` | Shared engine + lineMap (park SoT) |
| `tips/clevos-home/assets/components/notepad/clevos-notepad-element.js` | Dual-mode CE |
| `tips/clevos-home/assets/clevos-associations.js` | MIME / open |
| `scripts/sync-web.sh` | Mirrors tip `clevos-*.js` → `web/assets/` |
