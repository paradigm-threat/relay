const $ = (id) => document.getElementById(id);
const logEl = $("log");
$("version").textContent = `v${chrome.runtime.getManifest().version}`;

function log(line) {
  logEl.hidden = false;
  logEl.textContent += `${line}\n`;
  logEl.scrollTop = logEl.scrollHeight;
}

function optionsFromForm() {
  return {
    includeLikedSongs: $("liked").checked,
    includeLibraryAlbums: $("libAlbums").checked,
    includeLibraryArtists: $("libArtists").checked,
    enrichAlbums: $("enrichAlbums").checked,
    enrichArtists: $("enrichArtists").checked,
  };
}

async function activeYtmTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !tab.url?.startsWith("https://music.youtube.com/")) {
    throw new Error("Open a music.youtube.com tab first (and sign in for library export).");
  }
  return tab;
}

function downloadText(filename, text, mime) {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  return chrome.downloads.download({
    url,
    filename,
    saveAs: true,
  });
}

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === "progress" && message.progress) {
    const p = message.progress;
    const bits = [p.phase];
    if (p.title) bits.push(p.title);
    if (p.current != null && p.total != null) bits.push(`${p.current}/${p.total}`);
    if (p.tracks != null) bits.push(`${p.tracks} tracks`);
    if (p.count != null) bits.push(`count ${p.count}`);
    $("pageInfo").textContent = bits.join(" · ");
  }
});

async function ping() {
  const tab = await activeYtmTab();
  let res;
  try {
    res = await chrome.tabs.sendMessage(tab.id, { type: "ping" });
  } catch {
    // Tab predates the last extension reload: its content script is gone. Re-inject.
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["content.js"] });
    res = await chrome.tabs.sendMessage(tab.id, { type: "ping" });
  }
  if (!res?.ok) throw new Error(res?.error || "Bridge not responding — refresh the YTM tab");
  $("pageInfo").innerHTML = `Connected<br/><span class="ok">${res.href}</span><br/>Page: <code>${res.page?.kind || "?"}${res.page?.id ? ` · ${res.page.id}` : ""}</code>`;
  return tab;
}

async function runExport(type) {
  $("exportLibrary").disabled = true;
  $("exportCurrent").disabled = true;
  logEl.hidden = false;
  logEl.textContent = "";
  try {
    const tab = await ping();
    log(`Starting ${type}…`);
    const res = await chrome.tabs.sendMessage(tab.id, {
      type,
      options: optionsFromForm(),
    });
    if (!res?.ok) throw new Error(res?.error || "Export failed");

    const { json, csv, filenameBase } = res.result;
    log(`Done. playlists/tracks summary: ${JSON.stringify(json.summary || { tracks: json.tracksFlat?.length })}`);

    await downloadText(`${filenameBase}.json`, JSON.stringify(json, null, 2), "application/json");
    if ($("csv").checked && csv) {
      await downloadText(`${filenameBase}.csv`, csv, "text/csv");
    }
    $("pageInfo").innerHTML = `<span class="ok">Export complete</span> — check your Downloads folder.`;
  } catch (err) {
    $("pageInfo").textContent = String(err.message || err);
    log(`Error: ${err.message || err}`);
  } finally {
    $("exportLibrary").disabled = false;
    $("exportCurrent").disabled = false;
  }
}

$("exportLibrary").addEventListener("click", () => runExport("export-library"));
$("exportCurrent").addEventListener("click", () => runExport("export-current"));

async function toBackground(message) {
  const res = await chrome.runtime.sendMessage(message);
  if (!res?.ok) throw new Error(res?.error || "Queue helper not reachable");
  return res;
}

function showQueueStatus(st) {
  const c = st.counts || {};
  const parts = [
    `${c.queued || 0} queued`,
    `${c.done || 0} done`,
    `${c.failed || 0} failed`,
    `${st.done_today || 0}/${st.daily_cap} today`,
  ];
  let state = "running";
  if (st.paused) state = "paused";
  else if ((st.backoff_until || 0) * 1000 > Date.now()) {
    state = `backing off until ${new Date(st.backoff_until * 1000).toLocaleTimeString()} (${st.backoff_reason || "rate limit"})`;
  } else if (st.next_at && st.next_at * 1000 > Date.now()) {
    state = `next at ${new Date(st.next_at * 1000).toLocaleTimeString()}`;
  }
  const prio = (st.priority || []).length ? ` · priority: ${st.priority.join(" › ")}` : "";
  if (!st.cookies_at) state = "waiting for cookies (save token)";
  $("queueStatus").textContent = `Queue (helper v${st.version || "?"}): ${parts.join(" · ")} — ${state}${prio}`;
}

async function refreshQueueStatus() {
  try {
    showQueueStatus((await toBackground({ type: "queue-status" })).status);
  } catch (err) {
    $("queueStatus").textContent = `Queue: ${err.message || err}`;
  }
  const { uploadsSync: u } = await chrome.storage.local.get("uploadsSync");
  if (u?.at) {
    const at = new Date(u.at).toLocaleTimeString();
    $("queueStatus").textContent += u.error
      ? ` · upload info sync failed at ${at}: ${u.error}`
      : ` · upload info synced ${at} (${u.with_artist}/${u.received} with artist, ${u.fixed_done} files fixed)`;
  }
}

async function runQueue(scope) {
  const buttons = ["queueCurrent", "queueLibrary"].map($);
  buttons.forEach((b) => (b.disabled = true));
  logEl.hidden = false;
  logEl.textContent = "";
  try {
    const tab = await ping();
    log(`Collecting tracks (${scope})…`);
    const res = await chrome.tabs.sendMessage(tab.id, { type: "export-queue", options: { scope } });
    if (!res?.ok) throw new Error(res?.error || "Export failed");
    const { tracks, playlistCount } = res.result;
    log(`Found ${tracks.length} tracks in ${playlistCount} list(s); sending to helper…`);
    const { result } = await toBackground({ type: "queue-tracks", tracks });
    log(
      `Queued ${result.queued}; skipped ${result.skipped_upload} uploads, ` +
        `${result.skipped_playable} already playable, ${result.already_queued} already queued.`
    );
    await refreshQueueStatus();
  } catch (err) {
    log(`Error: ${err.message || err}`);
  } finally {
    buttons.forEach((b) => (b.disabled = false));
  }
}

$("saveToken").addEventListener("click", async () => {
  try {
    const res = await toBackground({ type: "queue-set-token", token: $("helperToken").value });
    $("helperToken").value = "";
    $("helperToken").placeholder = "Token saved";
    log(`Helper connected; sent ${res.cookies} cookies.`);
    await refreshQueueStatus();
  } catch (err) {
    $("queueStatus").textContent = `Queue: ${err.message || err}`;
  }
});
$("queueCurrent").addEventListener("click", () => runQueue("current"));
$("queueLibrary").addEventListener("click", () => runQueue("library"));
$("queuePause").addEventListener("click", () =>
  toBackground({ type: "queue-control", action: "pause" }).then(refreshQueueStatus, refreshQueueStatus)
);
$("queueResume").addEventListener("click", () =>
  toBackground({ type: "queue-control", action: "resume" }).then(refreshQueueStatus, refreshQueueStatus)
);
$("syncUploads").addEventListener("click", async () => {
  $("syncUploads").disabled = true;
  logEl.hidden = false;
  logEl.textContent = "";
  try {
    const tab = await ping();
    log("Reading your uploads…");
    const { result } = await toBackground({ type: "queue-sync-uploads", tabId: tab.id });
    log(
      `Uploads: ${result.received} songs (${result.with_artist} with an artist). ` +
        `Fixed ${result.fixed_done} downloaded, updated ${result.updated_queued} queued.`
    );
    await refreshQueueStatus();
  } catch (err) {
    log(`Error: ${err.message || err}`);
  } finally {
    $("syncUploads").disabled = false;
  }
});

chrome.storage.local.get("helperToken").then(async ({ helperToken }) => {
  if (!helperToken) return;
  $("helperToken").placeholder = "Token saved (Save again = resend cookies)";
  try {
    const { status } = await toBackground({ type: "queue-status" });
    if (!status.cookies_at) {
      const res = await toBackground({ type: "queue-push-cookies" });
      log(`Sent ${res.cookies} cookies to the helper.`);
    }
  } catch (err) {
    log(`Cookie push failed: ${err.message || err}`);
  }
  refreshQueueStatus();
});

function reconnect() {
  ping().catch((err) => {
    $("pageInfo").textContent = String(err.message || err);
  });
}

// The panel stays open across tabs and navigations, unlike a popup.
chrome.tabs.onActivated.addListener(reconnect);
chrome.tabs.onUpdated.addListener((_tabId, info, tab) => {
  if (tab.active && (info.status === "complete" || info.url)) reconnect();
});
setInterval(refreshQueueStatus, 30_000);
reconnect();
