/* Music features exposed by the web view and the platform adapters. */
(function (root) {
  'use strict';

  function cacheStorageAvailable() {
    try { return Boolean(root.caches && root.caches.open); }
    catch (_) { return false; }
  }

  function forPlatform(platform, runtime) {
    runtime = runtime || {};
    var desktop = ['macos', 'linux', 'windows'].includes(platform) && runtime.nativePlayer === true;
    var television = platform === 'webos';
    var webAudio = !television && Boolean(root.AudioContext || root.webkitAudioContext);

    return Object.freeze({
      hostLiveAudio: desktop && runtime.castEncoder === true,
      hostSynchronizedTracks: desktop,
      receiveLiveAudio: desktop || television,
      receiveSynchronizedTracks: desktop || television,
      discoverLanHosts: desktop || television,
      browseDlna: television,
      offlineCopies: desktop || (!television && (root.ClevertreeMusicNative?.offline === true || cacheStorageAvailable())),
      soulseek: runtime.soulseek !== false && !television && (desktop || root.ClevertreeMusicNative?.offline === true || cacheStorageAvailable()),
      crossfade: desktop || webAudio,
      loudness: desktop || webAudio,
      spectrum: desktop || webAudio,
    });
  }

  root.ClevertreeMusicCapabilities = Object.freeze({ forPlatform: forPlatform });
})(typeof window !== 'undefined' ? window : globalThis);
