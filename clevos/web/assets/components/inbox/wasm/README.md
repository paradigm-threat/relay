# clevos-inbox (native + WASM)

Shared Rust mailbox state for the ClevOS Inbox app (Notepad dual-ship pattern).

| Target | Command |
|--------|---------|
| OS binary | `cargo build --release --bin clevos-inbox` |
| Tests | `cargo test` |
| WASM | `./build-wasm.sh` → `../../tips/clevos-home/assets/components/inbox/wasm/` |

Core holds message list, status/box filters, selection, and dirty flags. The web UI is `<clevos-inbox>` (JS CE); optional egui shell is a thin status window.

See [`../../docs/NATIVE_COMPONENTS.md`](../../docs/NATIVE_COMPONENTS.md).
