# clevos-inbox (WASM)

Shared Rust mailbox state for the ClevOS Inbox web element. The desktop app is the Tauri `clevertree-inbox` binary in `clevertree-components/apps/inbox-tauri`.

| Target | Command |
|--------|---------|
| Tests | `cargo test` |
| WASM | `./build-wasm.sh` → `../../tips/clevos-home/assets/components/inbox/wasm/` |

Core holds message list, status/box filters, selection, and dirty flags. The UI is `<clevos-inbox>`.

See [`../../docs/NATIVE_COMPONENTS.md`](../../docs/NATIVE_COMPONENTS.md).
