// Relays the download queue to the local ClevOS helper (ytm-queue-helper.py) and keeps
// its cookie jar fresh from this signed-in Chrome session.
const HELPER = "http://127.0.0.1:5041";
const COOKIE_DOMAINS = ["youtube.com", "google.com"];

chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});

async function token() {
  const { helperToken } = await chrome.storage.local.get("helperToken");
  if (!helperToken) throw new Error("Set the helper token in the side panel first");
  return helperToken;
}

async function helper(path, body) {
  const res = await fetch(`${HELPER}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { "X-Clevos-Token": await token(), "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `helper ${res.status}`);
  return data;
}

async function pushCookies() {
  const cookies = [];
  const seen = new Set();
  for (const domain of COOKIE_DOMAINS) {
    for (const c of await chrome.cookies.getAll({ domain })) {
      const key = `${c.domain}\t${c.path}\t${c.name}`;
      if (seen.has(key)) continue;
      seen.add(key);
      cookies.push({
        domain: c.domain,
        path: c.path,
        secure: c.secure,
        expirationDate: c.expirationDate || 0,
        name: c.name,
        value: c.value,
      });
    }
  }
  return helper("/cookies", { cookies });
}

async function askTab(tabId, message) {
  try {
    return await chrome.tabs.sendMessage(tabId, message);
  } catch {
    // Tab predates the last extension reload: its content script is gone. Re-inject.
    await chrome.scripting.executeScript({ target: { tabId }, files: ["content.js"] });
    return chrome.tabs.sendMessage(tabId, message);
  }
}

// Real artist/album for the user's own uploads (YouTube only knows them as
// "Music Library Uploads"); the helper files queued and past downloads with them.
async function syncUploads(tabId) {
  if (!tabId) {
    const [tab] = await chrome.tabs.query({ url: "https://music.youtube.com/*" });
    if (!tab?.id) throw new Error("Open a music.youtube.com tab to sync upload info");
    tabId = tab.id;
  }
  const res = await askTab(tabId, { type: "export-uploads" });
  if (!res?.ok) throw new Error(res?.error || "Uploads export failed");
  const result = await helper("/uploads", { tracks: res.result.tracks });
  await chrome.storage.local.set({ uploadsSync: { at: Date.now(), ...result } });
  return result;
}

async function refreshBadge() {
  try {
    const st = await helper("/status");
    const { helperWasDown } = await chrome.storage.local.get("helperWasDown");
    if (helperWasDown) {
      await chrome.storage.local.set({ helperWasDown: false });
      pushCookies().catch(() => {});
      const { uploadsSync } = await chrome.storage.local.get("uploadsSync");
      if (uploadsSync?.error) {
        syncUploads().catch((err) =>
          chrome.storage.local.set({ uploadsSync: { at: Date.now(), error: String(err.message || err) } })
        );
      }
    }
    const queued = st.counts?.queued || 0;
    const level = st.activity?.level || "ok";
    const text = level === "bad" ? "!" : level === "wait" ? "zz" : queued ? String(Math.min(queued, 999)) : "";
    await chrome.action.setBadgeText({ text });
    await chrome.action.setBadgeBackgroundColor({ color: { bad: "#d93025", wait: "#b07d10", ok: "#1e8e3e" }[level] });
    await chrome.action.setTitle({ title: `YTM Metadata Export — ${st.activity?.label || "queue"}` });
  } catch {
    await chrome.storage.local.set({ helperWasDown: true });
    await chrome.action.setBadgeText({ text: "!" });
    await chrome.action.setBadgeBackgroundColor({ color: "#d93025" });
    await chrome.action.setTitle({ title: "YTM Metadata Export — helper offline" });
  }
}

function ensureAlarms() {
  chrome.alarms.create("cookies", { periodInMinutes: 360 });
  chrome.alarms.create("status", { periodInMinutes: 1 });
  chrome.alarms.create("uploads", { delayInMinutes: 1, periodInMinutes: 360 });
}

function startup() {
  ensureAlarms();
  chrome.storage.local.set({ helperWasDown: true });
  pushCookies().catch(() => {});
}

chrome.runtime.onInstalled.addListener(startup);
chrome.runtime.onStartup.addListener(startup);

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "cookies") pushCookies().catch(() => {});
  if (alarm.name === "status") refreshBadge();
  if (alarm.name === "uploads") {
    syncUploads().catch((err) =>
      chrome.storage.local.set({ uploadsSync: { at: Date.now(), error: String(err.message || err) } })
    );
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  (async () => {
    switch (message?.type) {
      case "queue-set-token":
        if (message.token?.trim()) await chrome.storage.local.set({ helperToken: message.token.trim() });
        ensureAlarms();
        sendResponse({ ok: true, cookies: (await pushCookies()).cookies });
        return;
      case "queue-push-cookies":
        sendResponse({ ok: true, cookies: (await pushCookies()).cookies });
        return;
      case "queue-tracks": {
        await pushCookies();
        const res = await helper("/enqueue", { tracks: message.tracks });
        refreshBadge();
        sendResponse({ ok: true, result: res });
        return;
      }
      case "queue-control":
        sendResponse({ ok: true, status: await helper(`/${message.action}`, {}) });
        refreshBadge();
        return;
      case "queue-status":
        sendResponse({ ok: true, status: await helper("/status") });
        return;
      case "queue-sync-uploads":
        sendResponse({ ok: true, result: await syncUploads(message.tabId) });
        return;
      default:
        return; // not ours (e.g. export progress for the side panel)
    }
  })().catch((err) => sendResponse({ ok: false, error: String(err.message || err) }));
  return message?.type?.startsWith("queue-");
});
