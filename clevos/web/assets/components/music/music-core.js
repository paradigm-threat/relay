/**
 * ClevertreeMusicCore: the Rust ct-music-core (clevertree-components/crates/ct-music-core) as
 * WASM, shared by music-library.js and <ct-music>. Same ops and JSON as Android (JNI) and desktop;
 * clevertree-components/fixtures/music/api documents every op.
 *
 *   ClevertreeMusicCore.ready().then(function (core) { core.call("shuffle.order", { n: 5, seed: 42 }); });
 *
 * `call` is synchronous once `ready()` has resolved and throws on `{ok:false}`.
 * Build: relay/clevos/scripts/build-music-wasm.sh → ./wasm/.
 */
(function (root) {
  "use strict";
  if (root.ClevertreeMusicCore) return;

  var script = typeof document !== "undefined" ? document.currentScript : null;
  var base = script && script.src ? script.src.replace(/[^/]*$/, "") : "/assets/components/music/";
  var wasm = null;
  var loading = null;

  function ready() {
    if (!loading) {
      loading = import(base + "wasm/ct_music_core.js").then(function (m) {
        return m.default({ module_or_path: base + "wasm/ct_music_core_bg.wasm" }).then(function () {
          wasm = m;
          return api;
        });
      });
      loading.catch(function (err) {
        console.warn("[ct-music] core failed to load", err);
        loading = null;
      });
    }
    return loading;
  }

  function call(op, input) {
    if (!wasm) throw new Error("ct-music core not loaded; await ClevertreeMusicCore.ready()");
    var env = JSON.parse(wasm.call(op, JSON.stringify(input || {})));
    if (!env.ok) throw new Error(op + ": " + env.error);
    return env.result;
  }

  var api = {
    base: base,
    ready: ready,
    call: call,
    isReady: function () {
      return !!wasm;
    },
  };
  root.ClevertreeMusicCore = api;
})(typeof window !== "undefined" ? window : globalThis);
