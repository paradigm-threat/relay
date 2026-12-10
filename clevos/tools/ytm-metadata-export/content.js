(() => {
  const CHANNEL = "ytm-meta-export";
  let seq = 0;
  const pending = new Map();

  const VERSION = chrome.runtime.getManifest().version;

  function injectBridge() {
    if (document.documentElement.dataset.ytmMetaBridge === VERSION) return;
    const script = document.createElement("script");
    script.src = chrome.runtime.getURL("page/bridge.js");
    script.dataset.version = VERSION;
    script.async = false;
    script.onload = () => script.remove();
    (document.head || document.documentElement).appendChild(script);
    document.documentElement.dataset.ytmMetaBridge = VERSION;
  }

  injectBridge();

  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    const msg = event.data;
    if (!msg || msg.source !== CHANNEL || msg.direction !== "from-page") return;

    if (msg.type === "progress") {
      chrome.runtime.sendMessage({ type: "progress", progress: msg.progress }).catch(() => {});
      return;
    }

    if (msg.requestId && pending.has(msg.requestId)) {
      const { resolve } = pending.get(msg.requestId);
      pending.delete(msg.requestId);
      resolve(msg);
    }
  });

  function callPage(type, options = {}, timeoutMs = 10 * 60 * 1000) {
    return new Promise((resolve, reject) => {
      const requestId = `r${Date.now()}-${++seq}`;
      pending.set(requestId, { resolve, reject });
      window.postMessage(
        { source: CHANNEL, direction: "to-page", type, options, requestId },
        "*"
      );
      setTimeout(() => {
        if (pending.has(requestId)) {
          pending.delete(requestId);
          reject(new Error("Timed out waiting for YouTube Music page bridge"));
        }
      }, timeoutMs);
    });
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    (async () => {
      injectBridge();
      if (message?.type === "ping") {
        const res = await callPage("ping", {}, 15_000);
        sendResponse({ ok: true, page: res.page, href: res.href });
        return;
      }
      if (["export-library", "export-current", "export-queue", "export-uploads"].includes(message?.type)) {
        await callPage("ping", {}, 15_000).catch(() => {});
        const res = await callPage(message.type, message.options || {});
        sendResponse(res);
        return;
      }
      sendResponse({ ok: false, error: "Unknown message" });
    })().catch((err) => sendResponse({ ok: false, error: String(err.message || err) }));
    return true;
  });
})();
