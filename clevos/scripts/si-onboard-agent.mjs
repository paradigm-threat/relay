#!/usr/bin/env node
/**
 * Onboard SI stopgap agent (MVP).
 *
 * Scheduled tick: health → panel/jobs/outbox → si_job_plan on each peer MCP.
 * Destructive / confirm-required: propose only (never auto-approve).
 * Optional loopback planner for RELAY_SI_BACKEND_URL → POST /api/si/plan.
 *
 * Usage:
 *   node si-onboard-agent.mjs --once
 *   node si-onboard-agent.mjs --serve
 *   node si-onboard-agent.mjs --install-user-timer
 *
 * Env:
 *   CLEVOS_SI_ONBOARD_PEERS          comma MCP bases (default http://127.0.0.1:8088)
 *   CLEVOS_SI_ONBOARD_STATE          state JSON path
 *   CLEVOS_SI_ONBOARD_AUTO_APPROVE_READONLY=1
 *   CLEVOS_SI_ONBOARD_PLANNER_BIND   default 127.0.0.1:18087
 *   CLEVOS_SI_ONBOARD_TICK_MS        serve-mode interval (default 30000)
 */
import { createServer } from 'http'
import { mkdirSync, readFileSync, writeFileSync, existsSync, copyFileSync } from 'fs'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'
import { homedir } from 'os'
import { execSync } from 'child_process'

const __dirname = dirname(fileURLToPath(import.meta.url))

function env(name, fallback = '') {
  const v = process.env[name]
  return v == null || String(v).trim() === '' ? fallback : String(v).trim()
}

function peerBases() {
  const raw = env('CLEVOS_SI_ONBOARD_PEERS', 'http://127.0.0.1:8088')
  return raw
    .split(',')
    .map((s) => s.trim().replace(/\/$/, ''))
    .filter(Boolean)
    .map((b) => b.replace(/\/api\/mcp\/clevos-os$/i, ''))
}

function statePath() {
  return env(
    'CLEVOS_SI_ONBOARD_STATE',
    join(homedir(), '.config', 'clevos', 'si-onboard-state.json')
  )
}

function plannerBind() {
  return env('CLEVOS_SI_ONBOARD_PLANNER_BIND', '127.0.0.1:18087')
}

function autoApproveReadonly() {
  return env('CLEVOS_SI_ONBOARD_AUTO_APPROVE_READONLY', '0') === '1'
}

function mcpUrl(base) {
  return `${base.replace(/\/$/, '')}/api/mcp/clevos-os`
}

async function health(base) {
  const res = await fetch(`${mcpUrl(base)}?health=1`, { credentials: 'omit' })
  if (!res.ok) return null
  return res.json()
}

let rpcId = 1
async function rpc(base, method, params) {
  const res = await fetch(mcpUrl(base), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: rpcId++,
      method,
      params: params || {},
    }),
  })
  const body = await res.json()
  return { status: res.status, body }
}

function toolPayload(body) {
  const text = body?.result?.content?.[0]?.text
  if (!text) return null
  try {
    return JSON.parse(text)
  } catch {
    return { raw: text }
  }
}

async function toolCall(base, name, args) {
  const r = await rpc(base, 'tools/call', { name, arguments: args || {} })
  return toolPayload(r.body)
}

function loadState() {
  const p = statePath()
  try {
    if (existsSync(p)) return JSON.parse(readFileSync(p, 'utf8'))
  } catch {
    /* ignore */
  }
  return { peers: [], ticks: 0 }
}

function saveState(state) {
  const p = statePath()
  mkdirSync(dirname(p), { recursive: true })
  writeFileSync(p, JSON.stringify(state, null, 2) + '\n')
}

function jobNeedsPlan(job) {
  if (!job || typeof job !== 'object') return false
  const st = String(job.status || '').toLowerCase()
  return st === 'pending' || st === 'planning'
}

function jobConfirmRequired(job) {
  if (!job) return true
  if (job.confirm_required === true) return true
  const steps = job.plan?.steps
  if (Array.isArray(steps)) {
    return steps.some((s) => s && s.confirm_required === true)
  }
  return false
}

function askFromJob(job, textByRef) {
  if (Array.isArray(job?.msg_refs)) {
    for (const ref of job.msg_refs) {
      if (textByRef[ref]) return textByRef[ref]
    }
  }
  if (job?.summary && !String(job.summary).startsWith('Awaiting')) return String(job.summary)
  return 'System status'
}

async function tickPeer(base) {
  const out = {
    base,
    health: false,
    mcpEnabled: false,
    curated: 0,
    planned: 0,
    proposed: 0,
    approved_readonly: 0,
    errors: [],
  }
  const textByRef = {}
  try {
    const h = await health(base)
    out.health = !!(h && h.mcpEnabled === true)
    out.mcpEnabled = out.health
    out.seedCount = h?.seedCount
    if (!out.health) {
      out.errors.push('mcp health failed')
      return out
    }

    // Drain outbox into Cache A so jobs exist for asks.
    const delta = await toolCall(base, 'si_outbox_delta', {})
    const lines = Array.isArray(delta?.lines) ? delta.lines : []
    for (const l of lines) {
      if (l?.msg_ref && l?.text) textByRef[l.msg_ref] = String(l.text)
    }
    if (lines.length) {
      const curate = await toolCall(base, 'si_curate_topics', {
        lines: lines.map((l) => ({
          msg_ref: l.msg_ref,
          text: l.text,
        })),
        use_cache: true,
      })
      out.curated = curate?.plan?.assignments?.length || lines.length
      const last = lines[lines.length - 1]?.msg_ref
      if (last) await toolCall(base, 'si_outbox_ack', { through_msg_ref: last })
    }

    const jobsDoc = await toolCall(base, 'si_jobs_list', {})
    const jobs = Array.isArray(jobsDoc?.jobs) ? jobsDoc.jobs : []
    for (const job of jobs) {
      if (!jobNeedsPlan(job)) continue
      if (job.kind && job.kind !== 'os') continue
      const ask = askFromJob(job, textByRef)
      const planned = await toolCall(base, 'si_job_plan', {
        job_id: job.job_id,
        ask,
      })
      out.planned += 1
      if (planned?.declined) continue
      const confirm =
        planned?.job?.confirm_required === true ||
        jobConfirmRequired(planned?.job) ||
        planned?.lookup_status === 'MISS'
      if (confirm) {
        out.proposed += 1
        continue
      }
      if (
        autoApproveReadonly() &&
        planned?.lookup_status === 'HIT' &&
        (planned?.job?.status === 'ready' || planned?.job?.status === 'Ready')
      ) {
        const ok = await toolCall(base, 'si_job_approve', {
          job_id: job.job_id,
          confirm: true,
        })
        if (ok?.executed === true || ok?.ok === true) out.approved_readonly += 1
      }
    }

    // Mesh history probe (feed stub for future IRC monitor).
    try {
      await toolCall(base, 'si_mesh_history', { limit: 5 })
    } catch {
      /* optional */
    }
  } catch (e) {
    out.errors.push(String(e && e.message ? e.message : e))
  }
  return out
}

async function runOnce() {
  const bases = peerBases()
  const peerResults = []
  for (const base of bases) {
    peerResults.push(await tickPeer(base))
  }
  const state = {
    ...loadState(),
    last_tick_at: Math.floor(Date.now() / 1000),
    last_ok: peerResults.some((p) => p.health),
    peers: peerResults,
    ticks: (loadState().ticks || 0) + 1,
    planner_bind: plannerBind(),
    auto_approve_readonly: autoApproveReadonly(),
  }
  saveState(state)
  console.log(JSON.stringify({ ok: state.last_ok, peers: peerResults }, null, 2))
  return state
}

async function lookupPlanViaMcp(templateId, slots) {
  const bases = peerBases()
  for (const base of bases) {
    try {
      const hit = await toolCall(base, 'si_cache_lookup', {
        template_id: templateId,
        slots: slots || {},
      })
      if (hit?.status === 'HIT' && hit.plan) {
        return {
          slots_schema: Array.isArray(hit.slots_schema)
            ? hit.slots_schema
            : Object.keys(slots || {}),
          summary: hit.plan.summary || `Onboard SI plan for ${templateId}`,
          confirm_required: !!(
            hit.plan.confirm_required ||
            (Array.isArray(hit.plan.steps) &&
              hit.plan.steps.some((s) => s && s.confirm_required))
          ),
          plan: hit.plan,
          source: hit.source || 'onboard',
        }
      }
    } catch {
      /* try next peer */
    }
  }
  // Stopgap MISS: read-only status stub (never silent destructive).
  return {
    slots_schema: Object.keys(slots || {}),
    summary: `Onboard stopgap MISS for ${templateId}`,
    confirm_required: true,
    plan: {
      summary: `Onboard stopgap MISS for ${templateId}`,
      confirm_required: true,
      steps: [
        {
          tool: 'os_sys_status',
          args: {},
          confirm_required: false,
        },
      ],
    },
    source: 'onboard_miss',
  }
}

function startPlannerServer() {
  const bind = plannerBind()
  const [host, portStr] = bind.includes(':') ? bind.split(':') : ['127.0.0.1', bind]
  const port = Number(portStr) || 18087

  const server = createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://${host}:${port}`)
    const send = (code, obj) => {
      const body = JSON.stringify(obj)
      res.writeHead(code, {
        'content-type': 'application/json',
        'content-length': Buffer.byteLength(body),
      })
      res.end(body)
    }

    if (req.method === 'GET' && (url.pathname === '/health' || url.pathname === '/')) {
      const st = loadState()
      return send(200, {
        ok: true,
        onboard: true,
        stopgap: true,
        last_tick_at: st.last_tick_at || 0,
        last_ok: !!st.last_ok,
        peers: st.peers || [],
        planner_bind: bind,
      })
    }

    if (req.method === 'POST' && url.pathname === '/api/si/plan') {
      let raw = ''
      for await (const chunk of req) raw += chunk
      let body = {}
      try {
        body = JSON.parse(raw || '{}')
      } catch {
        return send(400, { error: 'invalid json' })
      }
      const templateId = body.template_id || body.templateId
      if (!templateId) return send(400, { error: 'template_id required' })
      try {
        const planned = await lookupPlanViaMcp(templateId, body.slots || {})
        return send(200, planned)
      } catch (e) {
        return send(500, { error: String(e && e.message ? e.message : e) })
      }
    }

    send(404, { error: 'not found' })
  })

  server.listen(port, host, () => {
    console.log(`onboard SI planner listening on http://${host}:${port} (POST /api/si/plan)`)
    const st = loadState()
    st.planner_bind = bind
    st.planner_listening = true
    saveState(st)
  })
  return server
}

function installUserTimer() {
  const unitDir = join(homedir(), '.config', 'systemd', 'user')
  mkdirSync(unitDir, { recursive: true })
  const srcDir = join(__dirname, 'systemd')
  const serviceSrc = join(srcDir, 'clevos-si-onboard.service')
  const timerSrc = join(srcDir, 'clevos-si-onboard.timer')
  const serviceDst = join(unitDir, 'clevos-si-onboard.service')
  const timerDst = join(unitDir, 'clevos-si-onboard.timer')

  let service = readFileSync(serviceSrc, 'utf8')
  const node = process.execPath
  const script = join(__dirname, 'si-onboard-agent.mjs')
  service = service
    .replaceAll('@NODE@', node)
    .replaceAll('@SCRIPT@', script)
    .replaceAll('@HOME@', homedir())
  writeFileSync(serviceDst, service)
  copyFileSync(timerSrc, timerDst)

  try {
    execSync('systemctl --user daemon-reload', { stdio: 'inherit' })
    execSync('systemctl --user enable --now clevos-si-onboard.timer', { stdio: 'inherit' })
  } catch (e) {
    console.error('Wrote units to', unitDir, '— enable manually if systemctl failed:', e.message)
    process.exitCode = 1
    return
  }
  console.log('enabled clevos-si-onboard.timer')
}

async function main() {
  const args = process.argv.slice(2)
  if (args.includes('--install-user-timer')) {
    installUserTimer()
    return
  }
  if (args.includes('--serve')) {
    startPlannerServer()
    const ms = Number(env('CLEVOS_SI_ONBOARD_TICK_MS', '30000')) || 30000
    await runOnce()
    setInterval(() => {
      runOnce().catch((e) => console.error('tick error', e))
    }, ms)
    return
  }
  // default / --once
  const state = await runOnce()
  if (!state.last_ok) process.exitCode = 1
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
