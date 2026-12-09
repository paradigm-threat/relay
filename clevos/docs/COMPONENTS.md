# ClevOS components catalog

**Status:** locked · in-memory + lazy  
**Related:** [`NATIVE_COMPONENTS.md`](NATIVE_COMPONENTS.md) · [`SHELL_HOOK.md`](SHELL_HOOK.md) · relay-runtime [`CLEVERSCRIPT.md`](../../relay-runtime/docs/CLEVERSCRIPT.md) · [`PARK_NATIVE_COMPONENTS.md`](../../relay-runtime/docs/PARK_NATIVE_COMPONENTS.md)

## Decision

Apps, widgets, custom elements, and natives share **one iterable catalog**. Live source of truth at runtime is **in memory**. Tip [`components.json`](../tips/clevos-home/components.json) is an **optional one-shot seed** on first `list` / `filter` / `tags` when memory is empty — not hot-path I/O.

| Rule | Detail |
|------|--------|
| Lazy | No catalog work until something calls the API or `register` |
| In-memory | After first use, `list` / `filter` / `tags` are pure |
| Register | Park CE / native bootstrap may `register(entry)` into memory |
| Fallback | [`apps.json`](../tips/clevos-home/apps.json) remains for static park shells until fully migrated |

## Entry shape

```json
{
  "id": "ct-weather",
  "title": "Weather",
  "kinds": ["ce", "widget", "native"],
  "tag": "ct-weather",
  "href": "/console/",
  "embed": { "defaultSize": "m" },
  "platforms": ["web", "android", "tv"]
}
```

`kinds`: `app` | `widget` | `ce` | `native` (combinations allowed).

## Runtime API

CleverScript:

```js
import { list, get, filter, tags, register, capabilities } from '@relay/components'
filter({ kind: 'app' })
tags()
```

Browser (non-CS hosts): [`clevos-components.js`](../web/assets/clevos-components.js) → `globalThis.clevosComponents` with the same methods.

SI Markdown: `ClevertreeSiMarkdown.tags()` / `listComponents(kind)` prefer the in-memory catalog.

Android: [`TipCatalog`](../android/clevos/app/src/main/java/net/clevertree/clevos/ui/TipCatalog.kt) loads `assets/components.json` once.

## Consumers

- Shell home / All apps → `filter({ kind: 'app' })`
- Markdown / SI → `tags()` allowlist + widget iteration
- Compose Nova / TV → TipCatalog workspace / hotseat / widgets
