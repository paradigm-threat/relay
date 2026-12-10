// Shared helpers for content/background. Computes YouTube SAPISIDHASH auth.

async function sha1Hex(text) {
  const buf = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function getYtmCookies() {
  const urls = ["https://music.youtube.com", "https://www.youtube.com", "https://youtube.com"];
  const wanted = new Set([
    "SAPISID",
    "__Secure-1PAPISID",
    "__Secure-3PAPISID",
    "SID",
    "HSID",
    "SSID",
    "APISID",
    "__Secure-1PSID",
    "__Secure-3PSID",
  ]);
  const jar = {};
  for (const url of urls) {
    const list = await chrome.cookies.getAll({ url });
    for (const c of list) {
      if (wanted.has(c.name) || c.name.includes("SAPISID") || c.name.includes("SID")) {
        jar[c.name] = c.value;
      }
    }
  }
  return jar;
}

async function buildAuthorization(origin = "https://music.youtube.com") {
  const jar = await getYtmCookies();
  const sapisid = jar.SAPISID || jar["__Secure-3PAPISID"] || jar["__Secure-1PAPISID"];
  if (!sapisid) {
    throw new Error("No SAPISID cookie found — stay signed in on music.youtube.com");
  }

  const ts = Math.floor(Date.now() / 1000);
  const parts = [];

  async function push(name, value) {
    if (!value) return;
    const digest = await sha1Hex(`${ts} ${value} ${origin}`);
    parts.push(`${name} ${ts}_${digest}`);
  }

  await push("SAPISIDHASH", sapisid);
  await push("SAPISID1PHASH", jar["__Secure-1PAPISID"]);
  await push("SAPISID3PHASH", jar["__Secure-3PAPISID"]);

  return {
    authorization: parts.join(" "),
    cookieHeader: Object.entries(jar)
      .map(([k, v]) => `${k}=${v}`)
      .join("; "),
    hasSapisid: true,
  };
}

async function innertubeBrowseFromExtension(body) {
  const auth = await buildAuthorization();
  // Pull client context from the tab via messaging is preferred; fallback minimal context.
  const tab = (
    await chrome.tabs.query({ active: true, currentWindow: true })
  )[0];
  let context = null;
  let apiKey = null;
  if (tab?.id) {
    try {
      const [{ result }] = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        world: "MAIN",
        func: () => ({
          apiKey: window.ytcfg?.get?.("INNERTUBE_API_KEY"),
          context: window.ytcfg?.get?.("INNERTUBE_CONTEXT"),
        }),
      });
      apiKey = result?.apiKey;
      context = result?.context;
    } catch (_) {
      /* tab may not be YTM */
    }
  }
  if (!apiKey || !context) {
    throw new Error("Open a music.youtube.com tab so client context is available");
  }

  const payload = { ...body, context };
  const url = `https://music.youtube.com/youtubei/v1/browse?prettyPrint=false&key=${apiKey}`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: auth.authorization,
      "Content-Type": "application/json",
      "X-Goog-AuthUser": "0",
      "X-Goog-Visitor-Id": context.client?.visitorData || "",
      Origin: "https://music.youtube.com",
      "x-origin": "https://music.youtube.com",
    },
    body: JSON.stringify(payload),
    credentials: "include",
  });
  const data = await res.json();
  if (!res.ok || data.error) {
    throw new Error(data.error?.message || `browse failed (${res.status})`);
  }
  return data;
}
