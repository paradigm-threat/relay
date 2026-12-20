#!/usr/bin/env node
/**
 * Probe park + host bridge + tray journals, then iterate known auto-fixes.
 *
 * Usage:
 *   node scripts/clevos-debug-iterate.mjs
 *   CLEVOS_URL=https://clevos.app BRIDGE=http://127.0.0.1:8765 node scripts/clevos-debug-iterate.mjs
 *
 * Exit 0 only when no error-severity findings remain after optional fixes.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const URL = (process.env.CLEVOS_URL || 'https://clevos.app').replace(/\/$/, '')
const BRIDGE = (process.env.BRIDGE || process.env.CLEVOS_BRIDGE || 'http://127.0.0.1:8765').replace(
  /\/$/,
  ''
)
const STATE = process.env.CLEVOS_DEBUG_STATE || join(homedir(), '.local/state/clevos')
const REPORT = join(STATE, 'debug-iterate-report.json')
mkdirSync(STATE, { recursive: true })

const findings = []

function note(severity, code, msg, data) {
  findings.push({ severity, code, msg, data, t: new Date().toISOString() })
  const line = `[${severity}] ${code}: ${msg}`
  if (severity === 'error') console.error(line)
  else if (severity === 'warn') console.warn(line)
  else console.log(line)
}

async function probe(path) {
  const url = path.startsWith('http') ? path : URL + path
  try {
    const r = await fetch(url, { redirect: 'follow' })
    return { url, ok: r.ok, status: r.status }
  } catch (e) {
    return { url, ok: false, status: 0, error: String(e && e.message ? e.message : e) }
  }
}

async function bridgeJson(path, init) {
  const url = BRIDGE + path
  try {
    const r = await fetch(url, init)
    const j = await r.json().catch(() => ({}))
    return { ok: r.ok, status: r.status, j }
  } catch (e) {
    return { ok: false, status: 0, error: String(e && e.message ? e.message : e) }
  }
}

function trayActiveSince() {
  const r = spawnSync(
    'systemctl',
    ['--user', 'show', 'clevos-tray.service', '-p', 'ActiveEnterTimestamp', '--value'],
    { encoding: 'utf8' }
  )
  const raw = (r.stdout || '').trim()
  // Fallback: last 3 minutes
  return raw && raw !== 'n/a' ? raw : '3 min ago'
}

function journalTray(n = 80) {
  const since = trayActiveSince()
  const r = spawnSync(
    'journalctl',
    ['--user', '-u', 'clevos-tray.service', '--since', since, '-n', String(n), '--no-pager'],
    { encoding: 'utf8' }
  )
  return r.stdout || r.stderr || ''
}

function analyzeTrayLog(text) {
  const lines = text.split('\n')
  const spawnFails = lines.filter((l) => /tray-menu hook spawn:/.test(l))
  const recent = spawnFails.slice(-5)
  if (recent.length) {
    note('error', 'tray_hook_spawn', 'tray-menu hook spawn failures in journal', {
      sample: recent,
      count: spawnFails.length,
    })
  }
  const missing = lines.filter((l) => /tray menu hook missing/.test(l)).slice(-3)
  if (missing.length) {
    note('error', 'tray_hook_missing', 'tray menu hook path missing', { sample: missing })
  }
  // Fresh cache + no spawn errors ⇒ healthy even if older boots failed.
  const cache = join(homedir(), '.cache/clevos/tray-menu.json')
  if (existsSync(cache) && !recent.length) {
    try {
      const d = JSON.parse(readFileSync(cache, 'utf8'))
      if ((d.items || []).length >= 3) {
        note('info', 'tray_cache_ok', 'tray-menu cache healthy', {
          items: d.items.length,
          unread: d.inbox_unread,
        })
      }
    } catch (_) {}
  }
}

async function autoFixTrayNodePath() {
  const node = spawnSync('bash', ['-lc', 'command -v node'], { encoding: 'utf8' }).stdout.trim()
  if (!node) {
    note('error', 'node_missing', 'node not on PATH for current shell')
    return false
  }
  const dropIn = join(homedir(), '.config/systemd/user/clevos-tray.service.d/10-harden.conf')
  const dir = join(homedir(), '.config/systemd/user/clevos-tray.service.d')
  mkdirSync(dir, { recursive: true })
  const nodeDir = node.replace(/\/node$/, '')
  const desired = `[Service]
Environment=PATH=${nodeDir}:/home/ari/.local/bin:/usr/local/bin:/usr/bin:/bin
Environment=CLEVOS_NODE=${node}
RestartSec=5
`
  let cur = ''
  if (existsSync(dropIn)) cur = readFileSync(dropIn, 'utf8')
  if (!cur.includes('CLEVOS_NODE=' + node) || !cur.includes(nodeDir)) {
    writeFileSync(dropIn, desired)
    note('info', 'tray_path_fixed', 'updated clevos-tray PATH/CLEVOS_NODE drop-in', { node, dropIn })
    spawnSync('systemctl', ['--user', 'daemon-reload'], { encoding: 'utf8' })
    spawnSync('systemctl', ['--user', 'restart', 'clevos-tray.service'], { encoding: 'utf8' })
    await new Promise((r) => setTimeout(r, 1500))
    return true
  }
  return false
}

async function runBrowserDiagnose() {
  const chrome =
    spawnSync('bash', ['-lc', 'command -v google-chrome || command -v chromium || true'], {
      encoding: 'utf8',
    }).stdout.trim() || ''
  if (!chrome) {
    note('warn', 'chrome_missing', 'no chrome/chromium for headless diagnose')
    return null
  }
  // Headless load of All apps with diagnose query; dump DOM snippet only.
  // Full JS diagnose is flushed to bridge when scripts load + Private Network Access allows.
  const target = `${URL}/apps/index.html?clevosDebug=1&clevosDiagnose=1`
  const out = join(STATE, 'headless-apps.html')
  const r = spawnSync(
    chrome,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--user-data-dir=' + join(STATE, 'chrome-debug-profile'),
      `--dump-dom`,
      '--virtual-time-budget=8000',
      target,
    ],
    { encoding: 'utf8', timeout: 45000, maxBuffer: 8 * 1024 * 1024 }
  )
  const html = r.stdout || ''
  writeFileSync(out, html.slice(0, 500000))
  if (!/Inbox/i.test(html)) {
    note('error', 'headless_apps_missing_inbox', 'headless /apps/index.html DOM missing Inbox tile', {
      out,
    })
  } else {
    note('info', 'headless_apps_has_inbox', 'headless /apps/index.html DOM includes Inbox')
  }
  if (!/clevos-app-mounts\.js/.test(html)) {
    note('error', 'headless_apps_missing_mounts_script', 'apps page missing mounts script tag', {
      out,
    })
  }
  if (!/clevos-debug\.js/.test(html)) {
    note('warn', 'headless_apps_missing_debug_script', 'apps page missing clevos-debug.js', { out })
  }
  return { out, bytes: html.length }
}

async function main() {
  console.log(`clevos-debug-iterate url=${URL} bridge=${BRIDGE}`)

  // Round 1 — static probes
  const required = [
    '/apps.json',
    // Tip park returns directory JSON for trailing-slash dirs; probe index.html.
    '/inbox/index.html',
    '/fleet/index.html',
    '/apps/index.html',
    '/console/index.html',
    '/assets/clevos-debug.js',
    '/assets/clevos-app-mounts.js',
    '/assets/components/inbox/clevos-inbox-element.js',
    '/assets/components/inbox/wasm/clevos_inbox.js',
    '/assets/components/inbox/wasm/clevos_inbox_bg.wasm',
    '/assets/ux-kit/assets/app-tiles/inbox-dark.svg',
    '/hooks/client/get.jsx',
  ]
  for (const p of required) {
    const r = await probe(p)
    if (!r.ok) note('error', 'http_' + r.status, `${r.url} failed`, r)
    else console.log(`[ok] ${r.status} ${p}`)
  }

  // Guard: trailing-slash tip dirs are JSON listings (known park behavior).
  for (const dir of ['/apps/', '/inbox/', '/fleet/']) {
    const r = await fetch(URL + dir)
    const ct = r.headers.get('content-type') || ''
    const text = await r.text()
    if (/application\/json/i.test(ct) || (text.trim().startsWith('{') && text.includes('index.html'))) {
      note(
        'info',
        'tip_dir_json',
        `${dir} is tip directory JSON (use ${dir}index.html / native mounts)`,
        { contentType: ct }
      )
    }
  }

  const apps = await probe('/apps.json')
  if (apps.ok) {
    const r = await fetch(URL + '/apps.json')
    const data = await r.json()
    const ids = (data || []).map((a) => a.id)
    for (const id of ['inbox', 'fleet', 'console', 'chat', 'notepad', 'finder', 'settings']) {
      if (!ids.includes(id)) note('error', 'apps_json_missing_' + id, `apps.json missing ${id}`, { ids })
    }
    note('info', 'apps_json_ids', 'catalog ids', { ids })
  }

  // Host bridge
  const health = await bridgeJson('/health')
  if (!health.ok) {
    note('error', 'bridge_down', 'host bridge health failed', health)
  } else {
    note('info', 'bridge_ok', 'host bridge healthy', health.j)
    const appsB = await bridgeJson('/apps')
    const count = appsB.j && appsB.j.count
    if (!appsB.ok || !(count > 0)) {
      note('warn', 'bridge_apps_empty', 'device apps empty/unavailable', appsB)
    } else {
      note('info', 'bridge_apps', `device apps=${count}`)
    }
  }

  // Tray journals → auto-fix node PATH if needed
  const trayLog = journalTray(120)
  analyzeTrayLog(trayLog)
  if (findings.some((f) => f.code === 'tray_hook_spawn' || f.code === 'tray_hook_missing')) {
    const fixed = await autoFixTrayNodePath()
    if (fixed) {
      // clear spawn findings after fix and re-check
      for (let i = findings.length - 1; i >= 0; i--) {
        if (findings[i].code === 'tray_hook_spawn') findings.splice(i, 1)
      }
      await new Promise((r) => setTimeout(r, 2000))
      analyzeTrayLog(journalTray(40))
    }
  }

  await runBrowserDiagnose()

  // Post iterate findings (after browser) without re-ingesting them as client errors.
  await bridgeJson('/debug/log', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      source: 'clevos-debug-iterate',
      href: URL + '/',
      entries: findings.map((f) => ({
        level: f.severity === 'info' ? 'info' : f.severity,
        scope: 'iterate',
        msg: f.code + ': ' + f.msg,
        data: f.data,
      })),
    }),
  })

  // Pull bridge ring for real client-side issues (ignore our own iterate posts).
  const logs = await bridgeJson('/debug/logs?level=warn&limit=100')
  if (logs.ok && logs.j && Array.isArray(logs.j.entries)) {
    for (const e of logs.j.entries) {
      const src = e && e._meta && e._meta.source
      if (src === 'clevos-debug-iterate' || src === 'boot') continue
      if (e.level === 'error') {
        note('error', 'client_' + (e.scope || 'log'), e.msg || 'client error', e)
      }
    }
    note('info', 'bridge_debug_logs', `bridge warn+ entries=${logs.j.count}`, {
      path: logs.j.path,
    })
  } else if (health.ok) {
    note('warn', 'bridge_debug_endpoint', 'bridge /debug/logs unavailable — restart host bridge', logs)
  }

  const errors = findings.filter((f) => f.severity === 'error')
  const report = {
    ok: errors.length === 0,
    url: URL,
    bridge: BRIDGE,
    errors: errors.length,
    warns: findings.filter((f) => f.severity === 'warn').length,
    findings,
  }
  writeFileSync(REPORT, JSON.stringify(report, null, 2))
  console.log(`report → ${REPORT}`)
  if (!report.ok) {
    console.error(`FAILED with ${errors.length} error(s)`)
    process.exit(1)
  }
  console.log('OK clevos-debug-iterate')
}

main().catch((e) => {
  console.error(e)
  process.exit(2)
})
