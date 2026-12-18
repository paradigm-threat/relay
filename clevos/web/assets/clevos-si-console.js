/**
 * SI console — MCP status + live panel jobs + twofold cache glue.
 * Room composer is the sole ask input. Product language: SI, never "AI".
 *
 * Endpoint: same-origin /api/mcp/clevos-os on web. In OS app mode (launcher
 * user-agent token): http://127.0.0.1:8088/api/mcp/clevos-os, overridable with
 * ?mcp=URL or localStorage clevos.si.mcpUrl / clevosMcpBase.
 */
;(function () {
  'use strict'

  var DEFAULT_MCP = 'http://127.0.0.1:8088/api/mcp/clevos-os'
  var pollTimer = null
  var rpcId = 1

  function hostMode() {
    try {
      if (window.clevosProfile && typeof window.clevosProfile.hostMode === 'function') {
        return window.clevosProfile.hostMode()
      }
      return String(navigator.userAgent || '').toLowerCase().indexOf('clevos-host/') >= 0
    } catch (_) {
      return false
    }
  }

  function normalizeMcp(url) {
    var u = String(url || '').replace(/\/$/, '')
    if (!u) return DEFAULT_MCP
    if (/\/api\/mcp\/clevos-os$/i.test(u)) return u
    return u + '/api/mcp/clevos-os'
  }

  function mcpUrl() {
    if (!hostMode()) return location.origin + '/api/mcp/clevos-os'
    try {
      var q = new URLSearchParams(location.search).get('mcp')
      if (q) return normalizeMcp(q)
    } catch (_) {}
    try {
      var stored =
        localStorage.getItem('clevosMcpBase') || localStorage.getItem('clevos.si.mcpUrl')
      if (stored) return normalizeMcp(stored)
    } catch (_) {}
    return DEFAULT_MCP
  }

  function el(tag, cls, html) {
    var n = document.createElement(tag)
    if (cls) n.className = cls
    if (html != null) n.innerHTML = html
    return n
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
  }

  function topicTag(topicId) {
    if (topicId == null || topicId === '') return '[[t:0]]'
    return '[[t:' + String(topicId) + ']]'
  }

  /** Ensure SI/bot reply text carries the job topic tag (filter auto-annotation). */
  function tagSiReply(text, topicId) {
    var body = String(text || '').trim()
    var tag = topicTag(topicId)
    if (body.indexOf(tag) >= 0) return body
    return (body ? body + ' ' : '') + tag
  }

  function rpc(name, args) {
    var id = rpcId++
    return fetch(mcpUrl(), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: id,
        method: 'tools/call',
        params: { name: name, arguments: args || {} },
      }),
    })
      .then(function (r) {
        return r.json()
      })
      .then(function (body) {
        var text = body && body.result && body.result.content && body.result.content[0]
        text = text && text.text
        if (!text) return body
        try {
          return JSON.parse(text)
        } catch (_) {
          return { raw: text }
        }
      })
  }

  function statusClass(st) {
    st = String(st || '')
    if (st === 'awaiting_approval' || st === 'needs_approval') return 'cv-si-st-approve'
    if (st === 'pending' || st === 'planning' || st === 'running' || st === 'working')
      return 'cv-si-st-work'
    if (st === 'unresolved') return 'cv-si-st-unresolved'
    if (st === 'done' || st === 'ready') return 'cv-si-st-ok'
    if (st === 'failed' || st === 'cancelled') return 'cv-si-st-bad'
    return 'cv-si-st-idle'
  }

  function renderJobs(host, snap) {
    if (!host) return
    var jobs = (snap && snap.jobs) || []
    var topics = (snap && snap.topics) || []
    var topicById = {}
    topics.forEach(function (t) {
      topicById[t.id] = t
    })
    if (!jobs.length) {
      host.innerHTML =
        '<p class="cv-si-jobs-hint">No pending tasks. Asks are filed under topics (Unorganized if unknown).</p>'
      return
    }
    var html = '<ul class="cv-si-job-list">'
    jobs.forEach(function (j) {
      var t = topicById[j.topic_id] || {}
      var title = t.title || 'Topic ' + j.topic_id
      var st = j.status || 'pending'
      html +=
        '<li class="cv-si-job ' +
        statusClass(st) +
        '" data-job-id="' +
        escapeHtml(j.job_id) +
        '">' +
        '<div class="cv-si-job-row">' +
        '<span class="cv-si-job-topic">' +
        escapeHtml(title) +
        '</span>' +
        '<span class="cv-si-job-status" title="SI status">' +
        escapeHtml(st) +
        '</span></div>' +
        '<div class="cv-si-job-summary">' +
        escapeHtml(j.summary || j.template_id || j.kind || '') +
        '</div>' +
        '<div class="cv-si-job-actions">'
      if (st === 'awaiting_approval' || st === 'ready') {
        html +=
          '<button type="button" class="cv-btn" data-role="si-approve" data-job-id="' +
          escapeHtml(j.job_id) +
          '">Approve</button>'
      }
      if (st !== 'done' && st !== 'cancelled') {
        html +=
          '<button type="button" class="cv-btn cv-btn-ghost" data-role="si-cancel" data-job-id="' +
          escapeHtml(j.job_id) +
          '">Cancel</button>'
      }
      html +=
        '<a class="cv-btn cv-btn-ghost" data-role="si-details" href="/console/?topicId=' +
        encodeURIComponent(j.topic_id) +
        '" target="_blank" rel="noopener">Details</a>'
      html += '</div></li>'
    })
    html += '</ul>'
    if (snap.pending_reassign) {
      html +=
        '<div class="cv-si-reassign">' +
        '<p>Topic switch proposed — Authorize to reannotate.</p>' +
        '<button type="button" class="cv-btn" data-role="si-reassign-ok">Authorize switch</button>' +
        '</div>'
    }
    host.innerHTML = html
  }

  function wireJobActions(root) {
    if (!root || root.getAttribute('data-si-job-wired') === '1') return
    root.setAttribute('data-si-job-wired', '1')
    root.addEventListener('click', function (ev) {
      var btn = ev.target && ev.target.closest ? ev.target.closest('[data-role]') : null
      if (!btn) return
      var role = btn.getAttribute('data-role')
      var jobId = btn.getAttribute('data-job-id')
      if (role === 'si-approve' && jobId) {
        ev.preventDefault()
        rpc('si_job_approve', { job_id: jobId, confirm: true }).then(function () {
          refreshPanel(root)
        })
      } else if (role === 'si-cancel' && jobId) {
        ev.preventDefault()
        rpc('si_job_cancel', { job_id: jobId }).then(function () {
          refreshPanel(root)
        })
      } else if (role === 'si-reassign-ok') {
        ev.preventDefault()
        rpc('si_topic_reassign', { confirm: true }).then(function () {
          refreshPanel(root)
        })
      } else if (role === 'si-details') {
        // new tab via target=_blank
      }
    })
  }

  function refreshPanel(root) {
    var host =
      (root && root.querySelector && root.querySelector('[data-role="si-jobs-live"]')) ||
      document.getElementById('si-jobs-live')
    return rpc('si_panel_snapshot', {})
      .then(function (snap) {
        renderJobs(host, snap)
        wireJobActions(root || document)
        return snap
      })
      .catch(function () {
        if (host) {
          host.innerHTML =
            '<p class="cv-si-jobs-hint">SI panel offline — start gateway MCP on :8088.</p>'
        }
      })
  }

  function startPanelLive(root) {
    refreshPanel(root)
    if (pollTimer) clearInterval(pollTimer)
    pollTimer = setInterval(function () {
      refreshPanel(root)
    }, 4000)
  }

  /**
   * Twofold path: append → curate (Cache A) → plan OS job (Cache B) when applicable.
   * Returns curation + optional job result for callers / SI notices.
   */
  function ingestConsoleLines(lines) {
    var normalized = (lines || []).map(function (l, i) {
      return {
        msg_ref: l.msg_ref || l.id || 'local-' + Date.now() + '-' + i,
        text: l.text || l.body || '',
        nick: l.nick || '',
        ts: l.ts || Math.floor(Date.now() / 1000),
      }
    })
    return rpc('si_outbox_append', { lines: normalized }).then(function () {
      return rpc('si_curate_topics', { lines: normalized, use_cache: true })
    }).then(function (curated) {
      var assigns =
        (curated && curated.plan && curated.plan.assignments) ||
        (curated && curated.applied && curated.applied.assignments) ||
        []
      var jobsP = rpc('si_jobs_list', {})
      return jobsP.then(function (jl) {
        var jobs = (jl && jl.jobs) || []
        var planned = []
        var chain = Promise.resolve()
        assigns.forEach(function (a) {
          if (a.topic_id === 6) return
          var job = jobs.find(function (j) {
            return (
              j.topic_id === a.topic_id &&
              (j.msg_refs || []).indexOf(a.msg_ref) >= 0 &&
              j.kind === 'os'
            )
          })
          if (!job) return
          var askLine = normalized.find(function (n) {
            return n.msg_ref === a.msg_ref
          })
          chain = chain.then(function () {
            return rpc('si_job_plan', {
              job_id: job.job_id,
              ask: (askLine && askLine.text) || '',
            }).then(function (r) {
              planned.push(r)
              return r
            })
          })
        })
        return chain.then(function () {
          return { curated: curated, planned: planned, topicTag: topicTag }
        })
      })
    })
  }

  function mount() {
    if (document.getElementById('si-console')) return
    var host = document.querySelector('[data-si-console]')
    if (!host) return
    var root = el('section', 'si-console si-console-status')
    root.id = 'si-console'
    root.setAttribute('aria-label', 'SI MCP status')
    root.innerHTML =
      '<div class="si-console-bar">' +
      '<span class="cv-chip">SI</span>' +
      '<span class="si-console-hint">Room composer · live panel jobs · non-blocking</span>' +
      '<span class="si-console-mcp" title="MCP endpoint">' +
      escapeHtml(mcpUrl()) +
      '</span>' +
      '</div>'

    var style = document.createElement('style')
    style.textContent =
      '.si-console{display:flex;flex-direction:column;gap:6px;padding:8px 12px;' +
      'border-top:1px solid var(--cv-border,#334155);background:var(--cv-surface,#0f172a);' +
      'color:var(--cv-text,#e2e8f0);flex:0 0 auto}' +
      '.si-console-bar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;font-size:12px}' +
      '.si-console-hint{opacity:.75}.si-console-mcp{opacity:.55;font-family:ui-monospace,monospace;font-size:11px}' +
      '.cv-si-job-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px}' +
      '.cv-si-job{border:1px solid var(--cv-border,#334155);padding:8px;border-radius:6px}' +
      '.cv-si-job-row{display:flex;justify-content:space-between;gap:8px;font-size:12px}' +
      '.cv-si-job-status{font-weight:600;text-transform:uppercase;font-size:10px;letter-spacing:.04em}' +
      '.cv-si-st-approve .cv-si-job-status{color:#f59e0b}' +
      '.cv-si-st-work .cv-si-job-status{color:#38bdf8}' +
      '.cv-si-st-unresolved .cv-si-job-status{color:#a78bfa}' +
      '.cv-si-st-ok .cv-si-job-status{color:#4ade80}' +
      '.cv-si-st-bad .cv-si-job-status{color:#f87171}' +
      '.cv-si-job-actions{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}' +
      '.cv-si-job-summary{font-size:13px;opacity:.9;margin-top:4px}'
    document.head.appendChild(style)
    host.appendChild(root)

    fetch(mcpUrl() + '?health=1')
      .then(function (r) {
        return r.json()
      })
      .then(function (h) {
        var mcp = root.querySelector('.si-console-mcp')
        if (mcp && h && h.mcpEnabled) {
          mcp.textContent =
            mcpUrl() + ' · ' + (h.seedCount || '?') + ' seeds · tools ' + (h.toolCount || '?')
        }
      })
      .catch(function () {
        var mcp = root.querySelector('.si-console-mcp')
        if (mcp) mcp.textContent = mcpUrl() + ' · offline'
      })

    // Hook room send → twofold ingest (non-blocking)
    document.addEventListener('clevos:console-send', function (ev) {
      var detail = (ev && ev.detail) || {}
      var text = detail.text || detail.body
      if (!text) return
      ingestConsoleLines([{ text: text, nick: detail.nick || 'user', msg_ref: detail.msg_ref }])
        .then(function () {
          var panel = document.querySelector('#si-panel-body, #wm-si-panel-body, [data-si-panel]')
          refreshPanel(panel)
        })
        .catch(function () {})
    })
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mount)
  } else {
    mount()
  }

  window.clevosSiConsole = {
    mount: mount,
    mcpUrl: mcpUrl,
    rpc: rpc,
    tagSiReply: tagSiReply,
    topicTag: topicTag,
    ingestConsoleLines: ingestConsoleLines,
    startPanelLive: startPanelLive,
    refreshPanel: refreshPanel,
  }
})()
