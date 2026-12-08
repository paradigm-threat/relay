/**
 * Local-only system info widgets for Console SI panel.
 * Fail closed when room context is not local (fleet / unknown).
 */
;(function (global) {
  'use strict'

  function roomIsLocal() {
    try {
      var ctx = document.documentElement.getAttribute('data-clevos-room-context')
      if (ctx === 'fleet') return false
      if (ctx === 'local') return true
      // Console pages default to local
      if (document.body && document.body.getAttribute('data-room') === 'console') return true
    } catch (e) {}
    return false
  }

  function offHostHtml(label) {
    return (
      '<div class="cv-sysinfo cv-sysinfo-offhost" role="status">' +
      '<strong>' +
      label +
      '</strong>' +
      '<span>Only on this computer</span></div>'
    )
  }

  function readLocal() {
    var nav = global.navigator || {}
    var mem = nav.deviceMemory
    var cores = nav.hardwareConcurrency
    var online = nav.onLine
    var conn = nav.connection || nav.mozConnection || nav.webkitConnection
    var diskEstimate = null
    return {
      cpu: cores ? cores + ' cores (browser)' : null,
      load: null,
      memory: mem ? mem + ' GB deviceMemory' : null,
      disk: diskEstimate,
      battery: null,
      network: online === false ? 'Offline' : conn && conn.effectiveType ? conn.effectiveType : online ? 'Online' : null,
      sampledAt: new Date().toISOString(),
    }
  }

  function chip(metric, label, value, sampledAt) {
    var v = value == null || value === '' ? 'Not available on this device' : value
    return (
      '<div class="cv-sysinfo cv-sysinfo-chip" data-metric="' +
      metric +
      '">' +
      '<span class="cv-sysinfo-label">' +
      label +
      '</span>' +
      '<span class="cv-sysinfo-value">' +
      v +
      '</span>' +
      (sampledAt
        ? '<span class="cv-sysinfo-time">Checked ' + new Date(sampledAt).toLocaleTimeString() + '</span>'
        : '') +
      '</div>'
    )
  }

  function renderWidget(name, data) {
    if (!roomIsLocal()) {
      return offHostHtml(name)
    }
    switch (name) {
      case 'sysinfo.summary':
        return (
          '<div class="cv-sysinfo cv-sysinfo-summary">' +
          '<p>This computer · local Console</p>' +
          chip('cpu', 'CPU', data.cpu, data.sampledAt) +
          chip('memory', 'Memory', data.memory, data.sampledAt) +
          chip('network', 'Network', data.network, data.sampledAt) +
          '</div>'
        )
      case 'sysinfo.cpu':
        return chip('cpu', 'CPU', data.cpu, data.sampledAt)
      case 'sysinfo.memory':
        return chip('memory', 'Memory', data.memory, data.sampledAt)
      case 'sysinfo.disk':
        return chip('disk', 'Disk', data.disk || 'Not available on this device', data.sampledAt)
      case 'sysinfo.load':
        return chip('load', 'Load', data.load || 'Not available on this device', data.sampledAt)
      case 'sysinfo.battery':
        return chip('battery', 'Battery', data.battery || 'Not available on this device', data.sampledAt)
      case 'sysinfo.network':
        return chip('network', 'Network', data.network, data.sampledAt)
      case 'si.jobs':
        return (
          '<div class="cv-si-jobs" data-role="si-jobs-live" id="si-jobs-live">' +
          '<p class="cv-si-jobs-hint">Loading live tasks…</p></div>'
        )
      default:
        return ''
    }
  }

  function expandWidgets(md) {
    return String(md || '').replace(/\{\{widget:([a-z0-9.]+)\}\}/gi, function (_, name) {
      return '@@WIDGET:' + name + '@@'
    })
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
  }

  function inlineMarkdown(text) {
    return escapeHtml(text).replace(
      /\[([^\]]+)\]\(([^)]+)\)/g,
      function (_, label, href) {
        return '<a href="' + escapeHtml(href) + '">' + escapeHtml(label) + '</a>'
      }
    )
  }

  function simpleMarkdown(md) {
    var lines = String(md || '').split(/\n/)
    var html = []
    var inList = false
    lines.forEach(function (line) {
      if (/^##\s+/.test(line)) {
        if (inList) {
          html.push('</ul>')
          inList = false
        }
        html.push('<h2>' + escapeHtml(line.replace(/^##\s+/, '')) + '</h2>')
        return
      }
      if (/^#\s+/.test(line)) {
        if (inList) {
          html.push('</ul>')
          inList = false
        }
        html.push('<h1>' + escapeHtml(line.replace(/^#\s+/, '')) + '</h1>')
        return
      }
      if (/^-\s+/.test(line)) {
        if (!inList) {
          html.push('<ul>')
          inList = true
        }
        html.push('<li>' + inlineMarkdown(line.replace(/^-\s+/, '')) + '</li>')
        return
      }
      if (/^\[(.+)\]\((.+)\)$/.test(line.trim())) {
        if (inList) {
          html.push('</ul>')
          inList = false
        }
        var m = line.trim().match(/^\[(.+)\]\((.+)\)$/)
        html.push(
          '<p><a class="cv-btn" href="' +
            escapeHtml(m[2]) +
            '">' +
            escapeHtml(m[1]) +
            '</a></p>'
        )
        return
      }
      if (!line.trim()) {
        if (inList) {
          html.push('</ul>')
          inList = false
        }
        return
      }
      if (inList) {
        html.push('</ul>')
        inList = false
      }
      if (/@@WIDGET:/.test(line)) {
        html.push('<p>' + line + '</p>')
      } else {
        html.push('<p>' + inlineMarkdown(line) + '</p>')
      }
    })
    if (inList) html.push('</ul>')
    return html.join('\n')
  }

  function wireLocalDeepLinks(root) {
    if (!root || root.getAttribute('data-clevos-topic-links') === '1') return
    root.setAttribute('data-clevos-topic-links', '1')
    root.addEventListener('click', function (ev) {
      var a = ev.target && ev.target.closest ? ev.target.closest('a') : null
      if (!a) return
      var href = a.getAttribute('href') || ''
      var m = href.match(/^clevos:\/\/local\/([a-z0-9._-]+)/i)
      if (!m) return
      ev.preventDefault()
      if (window.clevosRoomMount && typeof window.clevosRoomMount.selectTopic === 'function') {
        window.clevosRoomMount.selectTopic(m[1], 'local')
      } else {
        document.dispatchEvent(
          new CustomEvent('clevos:select-topic', { detail: { bus: 'local', slug: m[1] } })
        )
      }
    })
  }

  function mountPanel(root, md) {
    var data = readLocal()
    var expanded = expandWidgets(md)
    var html = simpleMarkdown(expanded)
    html = html.replace(/@@WIDGET:([a-z0-9.]+)@@/gi, function (_, name) {
      return renderWidget(name, data)
    })
    root.innerHTML = html
    wireLocalDeepLinks(root)
  }

  function tryBattery(cb) {
    var data = readLocal()
    if (navigator.getBattery) {
      navigator
        .getBattery()
        .then(function (b) {
          data.battery =
            Math.round(b.level * 100) + '% · ' + (b.charging ? 'charging' : 'on battery')
          cb(data)
        })
        .catch(function () {
          cb(data)
        })
    } else {
      cb(data)
    }
  }

  function loadAndMount(root, url) {
    if (!root) return
    var src = url || '/assets/ux-kit/console/panel.md'
    fetch(src)
      .then(function (r) {
        return r.ok ? r.text() : Promise.reject(r.status)
      })
      .then(function (md) {
        tryBattery(function () {
          mountPanel(root, md)
          if (global.clevosSiConsole && typeof global.clevosSiConsole.startPanelLive === 'function') {
            global.clevosSiConsole.startPanelLive(root)
          }
        })
      })
      .catch(function () {
        root.innerHTML =
          '<div class="cv-banner-stub"><p>Could not load Console notes. Using a short welcome.</p></div>'
        mountPanel(
          root,
          '# Welcome to this computer\n\nI am the SI for this computer.\n\n{{widget:sysinfo.summary}}\n\n{{widget:si.jobs}}'
        )
        if (global.clevosSiConsole && typeof global.clevosSiConsole.startPanelLive === 'function') {
          global.clevosSiConsole.startPanelLive(root)
        }
      })
  }

  global.clevosSysinfo = {
    roomIsLocal: roomIsLocal,
    loadAndMount: loadAndMount,
    mountPanel: mountPanel,
  }
})(typeof window !== 'undefined' ? window : globalThis)
