#!/usr/bin/env node
/**
 * ClevOS tray menu client hook — customize labels/order here.
 *
 * Native tray runs this on an interval and caches JSON.
 * Opening the StatusNotifier menu reads that cache only — no network on click.
 *
 * Prefetch order (hardened):
 *   1. relay-ops /api/snapshot + /api/mail/list (loopback, no Bearer required)
 *   2. Public chat-host MCP fleet_snapshot (includes services[]) when loopback is down
 *   3. Optional Clevertree MCP cycle when CLEVOS_MCP_BEARER is set
 *
 * `fleet_status` drives the tray icon: offline (no fleet source reachable),
 * ok (reachable, no errors), error (reachable with node/service errors).
 *
 * Env: CLEVOS_URL, RELAY_OPS_URL, CLEVOS_CHAT_MCP, CLEVOS_MCP_BEARER, CLEVOS_TRAY_MENU_OUT
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import https from 'node:https';
import http from 'node:http';

const SHELL = (process.env.RELAY_WEB_URL || process.env.CLEVOS_URL || 'https://clevos.app/').replace(
  /\/?$/,
  '/',
);
const OPS = (process.env.RELAY_OPS_URL || 'http://127.0.0.1:7780').replace(/\/$/, '');
const CHAT_MCP = (process.env.CLEVOS_CHAT_MCP || 'https://api.clevertree.chat/mcp').replace(
  /\/$/,
  '',
);
const BEARER = (process.env.CLEVOS_MCP_BEARER || process.env.CLEVERTREE_MCP_WRITE_TOKEN || '').trim();
const FETCH_MS = Number(process.env.CLEVOS_TRAY_FETCH_MS || 6000);

function fetchJson(url, opts = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const lib = u.protocol === 'https:' ? https : http;
    const req = lib.request(
      url,
      {
        method: opts.method || 'GET',
        headers: opts.headers || {},
        timeout: opts.timeout || FETCH_MS,
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          try {
            resolve({
              ok: res.statusCode >= 200 && res.statusCode < 300,
              status: res.statusCode,
              j: JSON.parse(text || '{}'),
              text,
            });
          } catch {
            resolve({ ok: false, status: res.statusCode, j: null, text });
          }
        });
      },
    );
    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('timeout'));
    });
    if (opts.body) req.write(opts.body);
    req.end();
  });
}

async function mcpTool(name, args = {}, { anonymous = false } = {}) {
  if (!BEARER && !anonymous) return { ok: false, error: 'no_bearer' };
  const headers = { 'content-type': 'application/json' };
  if (BEARER && !anonymous) {
    headers.authorization = BEARER.startsWith('Bearer ') ? BEARER : `Bearer ${BEARER}`;
  }
  const body = JSON.stringify({ tool: name, arguments: args });
  try {
    const r = await fetchJson(CHAT_MCP, { method: 'POST', headers, body });
    if (!r.ok) return { ok: false, error: `http_${r.status}`, raw: r.j };
    return r.j && typeof r.j === 'object' ? r.j : { ok: false, error: 'bad_json' };
  } catch (e) {
    return { ok: false, error: String(e && e.message ? e.message : e) };
  }
}

function sep() {
  return { type: 'separator' };
}

function label(text) {
  return { type: 'label', label: String(text || '').slice(0, 96), enabled: false };
}

function open(text, pathOrUrl) {
  const url = /^https?:/i.test(pathOrUrl) ? pathOrUrl : SHELL.replace(/\/$/, '') + pathOrUrl;
  return { label: String(text || '').slice(0, 96), action: 'open', url };
}

function boxKey(m) {
  if (!m) return '(other)';
  if (m.origin) return String(m.origin);
  if (m.box) return String(m.box);
  const to = String(m.to || '');
  const at = to.lastIndexOf('@');
  if (at >= 0) {
    return (
      to
        .slice(at + 1)
        .replace(/[>,;\s].*$/, '')
        .toLowerCase() || '(other)'
    );
  }
  return '(other)';
}

async function refreshInbox() {
  let msgs = [];
  let host = '';
  // Prefer loopback ops (works without MCP Bearer); enrich with MCP when present.
  try {
    const r = await fetchJson(`${OPS}/api/mail/list`);
    if (r.ok && r.j) {
      msgs = r.j.messages || (r.j.mail && r.j.mail.messages) || [];
      host = r.j.host || '';
    }
  } catch (_) {}
  if (BEARER) {
    const mcp = await mcpTool('mail_list', {});
    if (mcp && mcp.ok !== false && (mcp.mail || mcp.messages)) {
      const mail = mcp.mail || {};
      const m2 = mail.messages || mcp.messages || [];
      if (Array.isArray(m2) && m2.length) {
        msgs = m2;
        host = mail.host || host;
      }
    }
  }
  if (!Array.isArray(msgs)) msgs = [];
  const unread = msgs.filter((m) => m && m.unread).length;
  const byBox = new Map();
  for (const m of msgs) {
    const box = boxKey(m);
    const row = byBox.get(box) || { domain: box, unread: 0, total: 0 };
    row.total += 1;
    if (m && m.unread) row.unread += 1;
    byBox.set(box, row);
  }
  return { msgs, unread, total: msgs.length, boxes: [...byBox.values()], host };
}

/** Loopback relay-ops first; fall back to the public chat-host MCP read tools. */
async function loadFleet() {
  try {
    const r = await fetchJson(`${OPS}/api/snapshot`);
    if (r.ok && r.j && typeof r.j === 'object') return { snap: r.j, source: 'ops' };
  } catch (_) {}
  const snapR = await mcpTool('fleet_snapshot', {}, { anonymous: true });
  if (snapR && snapR.ok !== false && snapR.snapshot) return { snap: snapR.snapshot, source: 'mcp' };
  return { snap: null, source: '' };
}

function nodeState(n) {
  if (n && typeof n.state === 'string' && n.state) return n.state;
  if (!(n && (n.healthy || n.ok || n.reachable))) return 'down';
  if (n.sync_ok === false) return 'drift';
  if (n.index_ok === false) return 'index';
  if (Array.isArray(n.ownership_bad_repos) && n.ownership_bad_repos.length) return 'ownership';
  return 'ok';
}

function fleetLinesFromSnapshot(snap) {
  const lines = [];
  if (!snap || typeof snap !== 'object') {
    lines.push(label('Fleet  offline (relay-ops and MCP unreachable)'));
    return { lines, status: 'offline', problems: ['fleet unreachable'] };
  }
  const problems = [];
  const nodes = Array.isArray(snap.nodes) ? snap.nodes : [];
  const ok = nodes.filter((n) => nodeState(n) === 'ok').length;
  lines.push(label(`Fleet  ${ok}/${nodes.length} nodes`));
  for (const n of nodes.slice(0, 10)) {
    const name = (n && (n.fqdn || n.host || n.name)) || '?';
    const short = String(name).split('.')[0];
    const st = nodeState(n);
    if (st !== 'ok') problems.push(`${short} ${st}`);
    const miss = Array.isArray(n.missing_repos) ? n.missing_repos.length : 0;
    const extra = miss ? ` missing=${miss}` : '';
    lines.push(label(`  ${short}  ${st}${extra}`));
  }
  const services = Array.isArray(snap.services) ? snap.services : [];
  if (services.length) {
    const up = services.filter((s) => s && s.ok).length;
    lines.push(label(`Services  ${up}/${services.length} ok`));
    for (const s of services) {
      if (!s || s.ok) continue;
      const what = s.kind === 'relay-gateway' ? `relay-gateway ${String(s.target || '').split('.')[0]}` : s.name;
      problems.push(`${what} down`);
      lines.push(label(`  ${what}  down${s.error ? ` (${String(s.error).slice(0, 40)})` : ''}`));
    }
  }
  if (snap.last_error) problems.push('relay-ops error');
  const ml = (snap.mesh_log && snap.mesh_log.lines) || [];
  const ch = (snap.mesh_log && snap.mesh_log.channel) || '#relay';
  if (Array.isArray(ml) && ml.length) {
    const raw = ml[ml.length - 1];
    let last = '';
    if (typeof raw === 'string') last = raw;
    else if (raw && typeof raw === 'object') {
      last = String(raw.text || raw.line || raw.msg || raw.message || JSON.stringify(raw));
    } else last = String(raw ?? '');
    last = last.replace(/\s+/g, ' ').slice(0, 72);
    lines.push(label(`${ch}  ${ml.length} lines`));
    if (last) lines.push(label(`  ${last}`));
  } else {
    lines.push(label(`${ch}  (no cached lines)`));
  }
  const status = problems.length || snap.fleet_status === 'error' ? 'error' : 'ok';
  return { lines, status, problems };
}

/** Optional MCP enrichment when Bearer is configured. */
async function cycleMcp() {
  if (!BEARER) return { lines: [], attention: false, used: false };
  const tools = [
    { name: 'fleet_drift', args: {} },
    { name: 'mesh_log', args: { limit: 8 } },
  ];
  const lines = [];
  let attention = false;
  const results = await Promise.all(tools.map((t) => mcpTool(t.name, t.args).then((r) => ({ t, r }))));
  for (const { t, r } of results) {
    if (!r || r.ok === false) {
      lines.push(label(`MCP ${t.name}: ${(r && r.error) || 'unavailable'}`));
      continue;
    }
    if (t.name === 'fleet_drift') {
      const drift = r.drift || r.snapshot || r;
      const tips = (drift && (drift.tips_drift || drift.tipsDrift)) || 0;
      const miss = (drift && (drift.missing_repos || drift.missing)) || [];
      const missN = Array.isArray(miss) ? miss.length : Number(miss) || 0;
      if (tips || missN) attention = true;
      lines.push(label(`MCP drift  tips=${tips} missing=${missN}`));
    } else if (t.name === 'mesh_log') {
      const log = Array.isArray(r.log) ? r.log : [];
      lines.push(label(`MCP #relay  ${log.length} lines`));
    }
  }
  return { lines, attention, used: true };
}

export async function buildMenu() {
  const [inbox, fleetSrc] = await Promise.all([refreshInbox(), loadFleet()]);
  const snap = fleetSrc.snap;
  const fleet = fleetLinesFromSnapshot(snap);
  const mcp = await cycleMcp();

  // Fleet lives in Inbox. Tip `/fleet/` redirects to the Inbox Fleet tab.
  const items = [
    open('Open Fleet', '/inbox/index.html?view=fleet'),
    open('Open Inbox', '/inbox/index.html'),
    open('Open Chat', '/?open=chat'),
    sep(),
    open(
      inbox.total === 0
        ? 'Inbox  (empty)'
        : inbox.unread > 0
          ? `Inbox  ${inbox.unread} unread · ${inbox.total} total`
          : `Inbox  ${inbox.total} total`,
      '/?open=inbox',
    ),
    ...inbox.boxes.map((b) =>
      open(
        b.unread > 0
          ? `  ${b.domain}  ${b.unread} unread · ${b.total} total`
          : `  ${b.domain}  ${b.total} total`,
        `/?open=inbox&box=${encodeURIComponent(b.domain)}`,
      ),
    ),
    sep(),
    ...fleet.lines,
    ...(mcp.lines.length ? [sep(), ...mcp.lines] : []),
    sep(),
    open('Mesh log (#relay)', '/?open=chat&channel=%23relay'),
    sep(),
    label('Music'),
    { label: 'Previous', action: 'music_prev' },
    { label: 'Play/Pause', action: 'music_toggle' },
    { label: 'Next', action: 'music_next' },
    { label: 'Open Music', action: 'music_open' },
    sep(),
    { label: 'Quit', action: 'quit' },
  ];

  const fleetStatus = fleet.status === 'ok' && mcp.attention ? 'error' : fleet.status;
  const fleetWord = { ok: 'fleet ok', error: 'fleet errors', offline: 'fleet offline' }[fleetStatus];
  const bits = [fleetWord];
  if (inbox.unread > 0) bits.push(`${inbox.unread} unread`);
  return {
    tooltip: `ClevOS · ${bits.join(' · ')}`,
    attention: fleetStatus !== 'ok' || inbox.unread > 0,
    fleet_status: fleetStatus,
    fleet_problems: fleet.problems.slice(0, 6),
    inbox_unread: inbox.unread,
    items,
    refreshed_at: new Date().toISOString(),
    source: { ops: fleetSrc.source === 'ops', public_mcp: fleetSrc.source === 'mcp', mcp: mcp.used },
  };
}

function atomicWrite(dest, body) {
  const dir = path.dirname(dest);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, `.tray-menu.${process.pid}.${Date.now()}.tmp`);
  fs.writeFileSync(tmp, body);
  fs.renameSync(tmp, dest);
}

async function main() {
  const menu = await buildMenu();
  // Reject empty catastrophic menus — keep previous cache if writing via OUT.
  if (!Array.isArray(menu.items) || menu.items.length < 3) {
    throw new Error('tray-menu: refused to publish empty/short menu');
  }
  const out = JSON.stringify(menu, null, 2);
  const dest = process.env.CLEVOS_TRAY_MENU_OUT;
  if (dest) atomicWrite(dest, out);
  else process.stdout.write(out + '\n');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
