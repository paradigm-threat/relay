# ct-notepad-core

The one Clevertree Notepad model, shared by every renderer:

- `NotepadBuffer` — text + undo/redo + dirty flag (API-compatible successor of
  `relay/clevos/native/clevos-notepad`).
- `NotepadDocument` — file identity (name/path/MIME), line-ending preservation,
  save text.
- `ViewPolicy` — what each form factor may show (`desktop`: preview/split/
  source; `mobile`: preview/source; `tv`: preview read-only), driven by
  `ct_schema::FormFactor`.
- `NotepadWasm` — the JS surface behind the web `<clevos-notepad>` element.

| Target | Command |
|--------|---------|
| Desktop app | `apps/notepad-desktop` (in this repo) |
| Tests | `cargo test -p ct-notepad-core` |
| WASM | `./build-wasm.sh [OUT_DIR]` → `ct_notepad_core.js` |

See the repo README ("Notepad") and `schemas/ct-notepad.schema.json`.
