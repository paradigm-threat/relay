/**
 * Day-desk scheduler — CleverScript is the final desider.
 *
 * Rust `@relay/schedule` owns parse / hostname filter / OS registrar I/O.
 * This hook decides whether *this* computer registers wall-clock edges
 * (fleet automation.json mode=local). Fire meaning stays in ct-schedule
 * → invokeAction. `@relay/jobs.schedule` is cooperative only.
 *
 * CleverScript `fetch` is synchronous: `{ ok, status, text }` (same as get.jsx).
 */
import {
  computerName,
  assignmentFor,
  shouldRegisterOs,
  parseDayMarkdown,
  filterForHost,
  replace as scheduleReplace,
  capabilities,
} from '@relay/schedule'

function field(obj, key) {
  if (!obj) return ''
  var v = obj[key]
  if (v === undefined || v === null) return ''
  return v
}

/**
 * Apply fleet day schedule for this host (sync CleverScript fetch).
 * @returns {object} status for diagnostics (`globalThis.clevosScheduleStatus`)
 */
export function applyDaySchedule() {
  var host = ''
  try {
    host = computerName() || ''
  } catch (eName) {
    host = ''
  }
  var caps = null
  try {
    caps = capabilities()
  } catch (eCaps) {
    caps = null
  }

  var autoResp = fetch('/hooks/client/fleet/automation.json')
  if (!autoResp || autoResp.ok !== true) {
    return {
      ok: false,
      hostname: host,
      error: 'automation ' + field(autoResp, 'status'),
      capabilities: caps,
    }
  }
  var auto = null
  try {
    auto = JSON.parse(autoResp.text)
  } catch (eJson) {
    return {
      ok: false,
      hostname: host,
      error: 'automation json',
      capabilities: caps,
    }
  }

  var asg = null
  try {
    asg = assignmentFor(auto, host)
  } catch (eAsg) {
    asg = null
  }

  var schedulePath = asg ? field(asg, 'path') : ''
  if (!schedulePath) schedulePath = 'hooks/client/schedules/day.md'
  var mdResp = fetch('/' + String(schedulePath).replace(/^\//, ''))
  if (!mdResp || mdResp.ok !== true) {
    return {
      ok: false,
      hostname: host,
      error: schedulePath + ' ' + field(mdResp, 'status'),
      capabilities: caps,
    }
  }
  var md = field(mdResp, 'text') || ''

  // Final desider: only local-mode assignments get OS clocks on this device.
  var mode = asg ? field(asg, 'mode') : ''
  var register = asg && shouldRegisterOs(mode)
  var parsed = []
  try {
    parsed = parseDayMarkdown(md) || []
  } catch (eParse) {
    parsed = []
  }
  var entries = register ? filterForHost(parsed, host) : []

  // Mark Linux bridge owned so ct-schedule does not double-POST /schedule.
  try {
    globalThis.clevosScheduleLinuxOwned = true
  } catch (eFlag) {}

  var replaceResult = null
  try {
    replaceResult = scheduleReplace(entries, { hostname: host })
  } catch (eRep) {
    replaceResult = { ok: false, message: '' + eRep, count: 0 }
  }

  return {
    ok: true,
    hostname: host,
    mode: mode || 'none',
    register: !!register,
    count: entries && entries.length ? entries.length : 0,
    replace: replaceResult,
    capabilities: caps,
    path: asg ? field(asg, 'path') : '',
  }
}

export default { applyDaySchedule }
