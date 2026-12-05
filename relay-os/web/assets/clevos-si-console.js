/**
 * SI console (M3) — dual input (CLI-style + natural language), non-blocking jobs.
 * Prefers local OS MCP: si_classify → si_cache_lookup before any backend.
 * Same tools as the onboard agent (agent = user). Product language: SI, never "AI".
 *
 * Endpoint default: http://127.0.0.1:8080/api/mcp/clevos-os
 * Override: ?mcp=URL  or  localStorage clevos.si.mcpUrl
 */
(function () {
  'use strict';

  var DEFAULT_MCP = 'http://127.0.0.1:8080/api/mcp/clevos-os';
  var jobSeq = 0;
  var jobs = [];

  function normalizeMcp(url) {
    var u = String(url || '').replace(/\/$/, '');
    if (!u) return DEFAULT_MCP;
    if (/\/api\/mcp\/clevos-os$/i.test(u)) return u;
    return u + '/api/mcp/clevos-os';
  }

  function mcpUrl() {
    try {
      var q = new URLSearchParams(location.search).get('mcp');
      if (q) return normalizeMcp(q);
    } catch (_) {}
    try {
      var stored =
        localStorage.getItem('clevosMcpBase') ||
        localStorage.getItem('clevos.si.mcpUrl');
      if (stored) return normalizeMcp(stored);
    } catch (_) {}
    return DEFAULT_MCP;
  }

  function rpc(method, params) {
    var id = Date.now() + Math.floor(Math.random() * 1000);
    return fetch(mcpUrl(), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: id, method: method, params: params || {} }),
    }).then(function (r) {
      return r.json();
    });
  }

  function toolPayload(body) {
    var text = body && body.result && body.result.content && body.result.content[0] && body.result.content[0].text;
    if (!text) return { error: (body && body.error) || 'empty tool result' };
    try {
      return JSON.parse(text);
    } catch (_) {
      return { raw: text };
    }
  }

  function el(tag, cls, html) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html != null) n.innerHTML = html;
    return n;
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function renderJobs(listEl) {
    listEl.innerHTML = '';
    jobs.slice().reverse().forEach(function (j) {
      var row = el('div', 'si-job si-job-' + j.status);
      var chip =
        j.cacheStatus === 'HIT'
          ? '<span class="cv-chip si-chip-hit">SI cache: ' + escapeHtml(j.source || 'local') + '</span>'
          : j.cacheStatus === 'MISS'
            ? '<span class="cv-chip si-chip-miss">SI cache: miss</span>'
            : j.cacheStatus === 'non_os'
              ? '<span class="cv-chip">non-OS</span>'
              : '';
      row.innerHTML =
        '<div class="si-job-head"><strong>#' +
        j.id +
        '</strong> <span class="si-job-status">' +
        escapeHtml(j.status) +
        '</span> ' +
        chip +
        '</div>' +
        '<div class="si-job-ask">' +
        escapeHtml(j.ask) +
        '</div>' +
        '<pre class="si-job-body">' +
        escapeHtml(j.detail || '') +
        '</pre>';
      if (j.pendingConfirm && j.plan) {
        var btn = el('button', 'cv-btn si-confirm-btn', 'Confirm + run plan');
        btn.type = 'button';
        btn.addEventListener('click', function () {
          runPlan(j);
        });
        row.appendChild(btn);
      }
      listEl.appendChild(row);
    });
  }

  function updateJob(id, patch, listEl) {
    for (var i = 0; i < jobs.length; i++) {
      if (jobs[i].id === id) {
        Object.assign(jobs[i], patch);
        break;
      }
    }
    renderJobs(listEl);
  }

  function runPlan(job) {
    var listEl = document.getElementById('si-console-jobs');
    if (!listEl || !job.plan || !job.plan.steps) return;
    updateJob(job.id, { status: 'running-tools', pendingConfirm: false }, listEl);
    var steps = job.plan.steps;
    var chain = Promise.resolve([]);
    steps.forEach(function (step) {
      chain = chain.then(function (acc) {
        var args = Object.assign({}, step.args || {});
        if (step.confirm_required) args.confirm = true;
        return rpc('tools/call', { name: step.tool, arguments: args }).then(function (body) {
          acc.push({ tool: step.tool, result: toolPayload(body) });
          return acc;
        });
      });
    });
    chain
      .then(function (acc) {
        updateJob(
          job.id,
          {
            status: 'done',
            detail: JSON.stringify({ classify: job.classify, plan: job.plan, results: acc }, null, 2),
          },
          listEl
        );
      })
      .catch(function (e) {
        updateJob(job.id, { status: 'error', detail: String(e) }, listEl);
      });
  }

  /**
   * Non-blocking enqueue: classify → lookup; input stays free for more asks.
   */
  function enqueueAsk(ask, listEl) {
    var id = ++jobSeq;
    var job = {
      id: id,
      ask: ask,
      status: 'classifying',
      cacheStatus: null,
      source: null,
      classify: null,
      plan: null,
      pendingConfirm: false,
      detail: '',
    };
    jobs.push(job);
    renderJobs(listEl);

    rpc('tools/call', { name: 'si_classify', arguments: { ask: ask } })
      .then(function (body) {
        var classified = toolPayload(body);
        updateJob(id, { classify: classified, status: 'looking-up', detail: JSON.stringify(classified, null, 2) }, listEl);

        if (classified.kind === 'non_os' || (!classified.template_id && classified.kind)) {
          updateJob(
            id,
            {
              status: 'done',
              cacheStatus: 'non_os',
              detail:
                JSON.stringify(classified, null, 2) +
                '\n\nNon-OS ask — backends deferred (M4). Clevertree Chat iframe remains available above.',
            },
            listEl
          );
          return null;
        }
        if (!classified.template_id) {
          updateJob(id, { status: 'error', detail: 'classify returned no template_id' }, listEl);
          return null;
        }
        return rpc('tools/call', {
          name: 'si_cache_lookup',
          arguments: {
            template_id: classified.template_id,
            slots: classified.slots || {},
          },
        }).then(function (lookupBody) {
          return { classified: classified, lookup: toolPayload(lookupBody) };
        });
      })
      .then(function (pair) {
        if (!pair) return;
        var lookup = pair.lookup;
        var needsConfirm =
          lookup.status === 'HIT' &&
          lookup.plan &&
          Array.isArray(lookup.plan.steps) &&
          lookup.plan.steps.some(function (s) {
            return s.confirm_required;
          });
        updateJob(
          id,
          {
            status: lookup.status === 'HIT' ? (needsConfirm ? 'awaiting-confirm' : 'hit') : 'miss',
            cacheStatus: lookup.status || 'MISS',
            source: lookup.source || 'local',
            plan: lookup.plan || null,
            pendingConfirm: !!needsConfirm,
            detail: JSON.stringify({ classify: pair.classified, lookup: lookup }, null, 2),
          },
          listEl
        );
        if (lookup.status === 'HIT' && lookup.plan && !needsConfirm) {
          runPlan(jobs.find(function (j) { return j.id === id; }));
        }
      })
      .catch(function (e) {
        updateJob(
          id,
          {
            status: 'error',
            detail:
              String(e) +
              '\n\nIs the gateway up? Try: curl -sS \'' +
              mcpUrl() +
              '?health=1\'',
          },
          listEl
        );
      });
  }

  function mount() {
    if (document.getElementById('si-console')) return;
    var host = document.querySelector('[data-si-console]') || document.body;
    var root = el('section', 'si-console');
    root.id = 'si-console';
    root.setAttribute('aria-label', 'SI console');
    root.innerHTML =
      '<div class="si-console-bar">' +
      '<span class="cv-chip">SI console</span>' +
      '<span class="si-console-hint">CLI or plain speech · non-blocking · classify → cache</span>' +
      '<span class="si-console-mcp" title="MCP endpoint">' +
      escapeHtml(mcpUrl()) +
      '</span>' +
      '</div>' +
      '<form class="si-console-form" id="si-console-form">' +
      '<input name="ask" type="text" autocomplete="off" ' +
      'placeholder="Install Firefox · shut down · os_pkg_install vlc" ' +
      'aria-label="SI ask" />' +
      '<button type="submit" class="cv-btn">Send</button>' +
      '</form>' +
      '<div class="si-console-jobs" id="si-console-jobs" role="log" aria-live="polite"></div>';

    var style = document.createElement('style');
    style.textContent =
      '.si-console{display:flex;flex-direction:column;gap:8px;padding:10px 12px;' +
      'border-top:1px solid var(--cv-border,#334155);background:var(--cv-surface,#0f172a);' +
      'color:var(--cv-text,#e2e8f0);flex:0 0 auto;max-height:42vh;min-height:140px}' +
      '.si-console-bar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;font-size:12px}' +
      '.si-console-hint{opacity:.75}.si-console-mcp{opacity:.55;font-family:ui-monospace,monospace;font-size:11px}' +
      '.si-console-form{display:flex;gap:8px}.si-console-form input{flex:1;min-width:0;padding:10px 12px;' +
      'border-radius:8px;border:1px solid var(--cv-border,#334155);background:var(--cv-surface-sunken,#020617);color:inherit}' +
      '.si-console-jobs{overflow:auto;display:flex;flex-direction:column;gap:8px}' +
      '.si-job{border:1px solid var(--cv-border,#334155);border-radius:8px;padding:8px 10px;background:#111827}' +
      '.si-job-head{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-bottom:4px}' +
      '.si-job-ask{font-size:13px;margin-bottom:4px}.si-job-body{margin:0;font-size:11px;white-space:pre-wrap;' +
      'max-height:120px;overflow:auto;opacity:.85}.si-chip-hit{background:#14532d;color:#bbf7d0}' +
      '.si-chip-miss{background:#7c2d12;color:#fed7aa}.si-confirm-btn{margin-top:6px}' +
      'html.cv-embed .si-console{max-height:36vh}';
    document.head.appendChild(style);

    if (host === document.body) {
      host.appendChild(root);
    } else {
      host.appendChild(root);
    }

    var form = document.getElementById('si-console-form');
    var listEl = document.getElementById('si-console-jobs');
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var input = form.elements.ask;
      var ask = (input.value || '').trim();
      if (!ask) return;
      input.value = '';
      // Non-blocking: do not await — user may send again immediately.
      enqueueAsk(ask, listEl);
      input.focus();
    });

    // Health probe (non-blocking)
    fetch(mcpUrl() + '?health=1')
      .then(function (r) {
        return r.json();
      })
      .then(function (h) {
        var mcp = root.querySelector('.si-console-mcp');
        if (mcp && h && h.mcpEnabled) {
          mcp.textContent =
            mcpUrl() + ' · ' + (h.seedCount || '?') + ' seeds · tools ' + (h.toolCount || '?');
        }
      })
      .catch(function () {
        var mcp = root.querySelector('.si-console-mcp');
        if (mcp) mcp.textContent = mcpUrl() + ' · offline';
      });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mount);
  } else {
    mount();
  }
})();
