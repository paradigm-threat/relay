# themed-styler canonical source (Phase 1)

**Product role:** shared style resolve for every host (web CSS sheet vs flat native maps). Goal is **experience recognition** across OS painters — not pixel match. See [`../VISION.md`](../VISION.md) § Cross-platform UI · [`CROSS_PLATFORM_STACK.md`](CROSS_PLATFORM_STACK.md) · [`../../relay-runtime/docs/STYLE_RESOLUTION.md`](../../relay-runtime/docs/STYLE_RESOLUTION.md).

## Product canonical (Relay builds)

**Single path for `relay-runtime` / CI:**

[`relay-gateway/themed-styler`](../../relay-gateway/themed-styler) **v1.2.10**

```toml
# relay-runtime/Cargo.toml
themed-styler = { version = "1.2.10", path = "../relay-gateway/themed-styler" }
```

Do **not** point product builds at `/home/ari/dev/themed-styler` until that repo is the in-tree (or published) source of truth for CI — sibling path breaks GitLab jobs that only clone relay.

## Standalone publish tree

[`/home/ari/dev/themed-styler`](../../../themed-styler) **v1.2.11+** — public/npm/wasm packaging repo.

Phase 1 synced product APIs into standalone so it is no longer missing:

- `State.viewport_width`
- `State::css_for_web_system`
- `prefix_css_selectors` (+ helpers)
- matching unit tests

## Drift rule

| Change type | Land first in |
|-------------|----------------|
| Product / park / `style_resolve` required APIs | **gateway vendored** tree, then port to standalone |
| npm/wasm packaging-only | standalone, then decide if product needs it |

Long-term (later phase): extract one crate (workspace member or published crates.io) and replace the vendored copy with a versioned dependency. Until then **product = gateway path only**.

## Feature matrix (Phase 3)

| Feature | Pulls | When |
|---------|-------|------|
| *(default)* | core resolve + `log` | Always (relay-runtime embeds) |
| `wasm` | `wasm-bindgen` | wasm32 relay-runtime |
| `android` | `jni`, `android_logger` | Android JNI |
| `ios` | `ios_ffi` module | Apple targets that need C FFI |
| `ffi` | `ffi.rs` C ABI | Standalone C consumers only |

- **crate-type:** `rlib` + `cdylib` (no `staticlib`)
- **Removed always-on:** `libc`, `android_logger`
- **wasm-opt:** enabled for wasm-pack release profile

## Orphans (Phase 2)

Deleted unreferenced: `tailwind.rs`, `theme.rs`, `android.rs`, `web.rs`, `wasm.rs`, `units.rs`, `shorthands.rs`, `tests.rs` from both trees.

## Verify

```bash
cd /home/ari/dev/relay/relay-gateway/themed-styler && cargo test --lib css_for_web_system
cd /home/ari/dev/themed-styler && cargo test --lib css_for_web_system
cd /home/ari/dev/relay/relay-runtime && cargo check -p relay-runtime
# default tree must not include android_logger / jni / libc
cargo tree -p themed-styler -e normal | rg 'android_logger|jni |libc ' || echo OK
```
