/**
 * clevos Markdown — OS-wide shared renderer (singleton / cached).
 *
 * Reuse strategy (see docs/MARKDOWN.md):
 * - One global `window.clevosMarkdown` after the script loads once.
 * - `getEngine()` returns a single cached engine; tips must not construct
 *   a second parser per open / per keystroke.
 * - Callers update preview DOM in place via `render` / `renderInto`;
 *   they must not re-import or remount this module for live preview.
 * - Debounce live preview in the host (Notepad uses ~160ms).
 */
;(function (global) {
  if (global.clevosMarkdown && global.clevosMarkdown.__clevosMdSingleton) {
    return
  }

  var MD_MIME = 'text/markdown'
  var MD_EXTS = ['.md', '.markdown']
  var PREVIEW_DEBOUNCE_MS = 160

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
  }

  /** Same scheme policy as the room sanitizer (ct-builtins.js isUnsafeUrl). */
  function isUnsafeUrl(u) {
    var s = String(u || '').replace(/[\u0000-\u0020\u007f]+/g, '').toLowerCase()
    return /^(javascript|vbscript|data|file):/.test(s)
  }

  /** Resolve a relative image src against the document base (opts.baseUrl). */
  function resolveImageUrl(url, opts) {
    var u = String(url || '')
    if (!u || !opts || !opts.baseUrl) return u
    if (/^(https?:)?\/\//i.test(u) || u.charAt(0) === '/' || u.charAt(0) === '#') return u
    try {
      return new URL(u, opts.baseUrl).toString()
    } catch (e) {
      return u
    }
  }

  function isMarkdown(mime, name) {
    var m = String(mime || '').toLowerCase()
    if (m === MD_MIME || m === 'text/x-markdown') return true
    var n = String(name || '').toLowerCase()
    for (var i = 0; i < MD_EXTS.length; i++) {
      if (n.endsWith(MD_EXTS[i])) return true
    }
    return false
  }

  function inlineFormat(text, opts) {
    var s = escapeHtml(text)
    s = s.replace(/`([^`]+)`/g, '<code>$1</code>')
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    s = s.replace(/__([^_]+)__/g, '<strong>$1</strong>')
    s = s.replace(/(^|[^*])\*([^*]+)\*(?!\*)/g, '$1<em>$2</em>')
    s = s.replace(/(^|[^_])_([^_]+)_(?!_)/g, '$1<em>$2</em>')
    // Images before links so ![alt](src) is not eaten as a link; unsafe
    // schemes degrade to the alt text (mirrors ct-builtins inline()).
    s = s.replace(
      /!\[([^\]]*)\]\(\s*([^)\s]+)(?:\s+&quot;[^)]*?&quot;)?\s*\)/g,
      function (_, alt, src) {
        var raw = src.replace(/&amp;/g, '&')
        if (isUnsafeUrl(raw)) return alt
        return (
          '<img src="' +
          escapeHtml(resolveImageUrl(raw, opts)) +
          '" alt="' +
          alt +
          '" loading="lazy" style="max-width:100%;height:auto;border-radius:8px" />'
        )
      }
    )
    s = s.replace(
      /\[([^\]]+)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)/g,
      function (_, label, href, title) {
        if (isUnsafeUrl(href.replace(/&amp;/g, '&'))) return label
        var t = title ? ' title="' + escapeHtml(title) + '"' : ''
        return '<a href="' + escapeHtml(href) + '"' + t + '>' + label + '</a>'
      }
    )
    return s
  }

  function attrLine(start, end) {
    var a = ' data-source-line="' + start + '"'
    if (end != null && end !== start) a += ' data-source-line-end="' + end + '"'
    return a
  }

  /**
   * Lightweight CommonMark-ish block parser with 1-based line anchors.
   * Enough for Notepad preview + future line↔DOM editor mapping.
   */
  function MarkdownEngine() {
    this.id = 'clevos-md-v1'
  }

  MarkdownEngine.prototype.render = function (src, opts) {
    opts = opts || {}
    var text = src == null ? '' : String(src)
    var lines = text.split(/\n/)
    var html = []
    var blocks = []
    var i = 0

    function pushBlock(tag, start, end, inner) {
      blocks.push({ tag: tag, line: start, endLine: end })
      html.push('<' + tag + attrLine(start, end) + '>' + inner + '</' + tag + '>')
    }

    while (i < lines.length) {
      var line = lines[i]
      var lineNo = i + 1
      var trimmed = line.replace(/\s+$/, '')

      if (!trimmed.trim()) {
        i++
        continue
      }

      // Fenced code
      var fence = trimmed.match(/^(`{3,}|~{3,})(.*)$/)
      if (fence) {
        var mark = fence[1][0]
        var fenceLen = fence[1].length
        var lang = (fence[2] || '').trim()
        var start = lineNo
        var body = []
        i++
        while (i < lines.length) {
          var close = lines[i].match(/^(`{3,}|~{3,})\s*$/)
          if (
            close &&
            close[1][0] === mark &&
            close[1].length >= fenceLen
          ) {
            break
          }
          body.push(lines[i])
          i++
        }
        var end = i < lines.length ? i + 1 : lines.length
        var codeInner =
          '<code' +
          (lang ? ' class="language-' + escapeHtml(lang) + '"' : '') +
          '>' +
          escapeHtml(body.join('\n')) +
          '</code>'
        blocks.push({ tag: 'pre', line: start, endLine: end })
        html.push('<pre' + attrLine(start, end) + '>' + codeInner + '</pre>')
        if (i < lines.length) i++
        continue
      }

      // ATX heading
      var heading = trimmed.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/)
      if (heading) {
        var level = heading[1].length
        pushBlock('h' + level, lineNo, lineNo, inlineFormat(heading[2], opts))
        i++
        continue
      }

      // Horizontal rule
      if (/^(\*{3,}|-{3,}|_{3,})\s*$/.test(trimmed.trim())) {
        blocks.push({ tag: 'hr', line: lineNo, endLine: lineNo })
        html.push('<hr' + attrLine(lineNo, lineNo) + ' />')
        i++
        continue
      }

      // Blockquote
      if (/^>\s?/.test(trimmed)) {
        var qStart = lineNo
        var qParts = []
        while (i < lines.length && /^>\s?/.test(lines[i])) {
          qParts.push(lines[i].replace(/^>\s?/, ''))
          i++
        }
        var qEnd = i
        pushBlock('blockquote', qStart, qEnd, inlineFormat(qParts.join('\n'), opts))
        continue
      }

      // Unordered list
      if (/^[-*+]\s+/.test(trimmed)) {
        var uStart = lineNo
        var uItems = []
        while (i < lines.length && /^[-*+]\s+/.test(lines[i])) {
          var uItemLine = i + 1
          var uText = lines[i].replace(/^[-*+]\s+/, '')
          uItems.push(
            '<li' + attrLine(uItemLine, uItemLine) + '>' + inlineFormat(uText, opts) + '</li>'
          )
          i++
        }
        var uEnd = i
        blocks.push({ tag: 'ul', line: uStart, endLine: uEnd })
        html.push('<ul' + attrLine(uStart, uEnd) + '>' + uItems.join('') + '</ul>')
        continue
      }

      // Ordered list
      if (/^\d+[.)]\s+/.test(trimmed)) {
        var oStart = lineNo
        var oItems = []
        while (i < lines.length && /^\d+[.)]\s+/.test(lines[i])) {
          var oItemLine = i + 1
          var oText = lines[i].replace(/^\d+[.)]\s+/, '')
          oItems.push(
            '<li' + attrLine(oItemLine, oItemLine) + '>' + inlineFormat(oText, opts) + '</li>'
          )
          i++
        }
        var oEnd = i
        blocks.push({ tag: 'ol', line: oStart, endLine: oEnd })
        html.push('<ol' + attrLine(oStart, oEnd) + '>' + oItems.join('') + '</ol>')
        continue
      }

      // SI component block (<ct-weather>, <ct-music>, …): hand the raw
      // block to the room sanitizer (ClevertreeSiMarkdown from
      // ct-builtins.js) so the allowlist lives in exactly one place. If
      // it is not loaded, or the tag is not allowlisted there, fall
      // through and render the block as escaped text.
      if (/^<ct-[a-z-]+[\s/>]/.test(trimmed)) {
        var ctStart = lineNo
        var ctLines = [lines[i]]
        i++
        function affirmBalance(text) {
          var open = (text.match(/<ct-affirm[\s>]/gi) || []).length
          var close = (text.match(/<\/ct-affirm\s*>/gi) || []).length
          return open - close
        }
        var ctText = ctLines.join('\n')
        while (i < lines.length && affirmBalance(ctText) > 0) {
          ctLines.push(lines[i])
          i++
          ctText = ctLines.join('\n')
        }
        while (
          i < lines.length &&
          lines[i].trim() &&
          /^<ct-[a-z-]+[\s/>]/.test(lines[i].trim())
        ) {
          ctLines.push(lines[i])
          i++
        }
        var ctEnd = i
        var si = global.ClevertreeSiMarkdown
        var rendered = ''
        try {
          rendered = si && si.render ? si.render(ctLines.join('\n')) : ''
        } catch (err) {
          var tagName = (trimmed.match(/^<(ct-[a-z-]+)/) || [])[1] || 'ct-block'
          var where = 'lines ' + ctStart + '–' + ctEnd + ' of the document'
          var box = global.ClevosContain
            ? global.ClevosContain.boundary(tagName, err).outerHTML
            : '<div class="relay-error-boundary">[' + escapeHtml(tagName) + '] ' +
              escapeHtml(String(err && err.message ? err.message : err)) + '</div>'
          blocks.push({ tag: 'div', line: ctStart, endLine: ctEnd })
          html.push(
            '<div' + attrLine(ctStart, ctEnd) + '>' + box.replace(/<\/div>$/, '<div>' + escapeHtml(where) + '</div></div>') + '</div>'
          )
          continue
        }
        if (rendered && rendered.indexOf('<ct-') >= 0) {
          blocks.push({ tag: 'div', line: ctStart, endLine: ctEnd })
          html.push('<div' + attrLine(ctStart, ctEnd) + '>' + rendered + '</div>')
          continue
        }
        i = ctStart - 1 // rewind: render as a normal paragraph below
      }

      // Paragraph (consume until blank / block start)
      var pStart = lineNo
      var pLines = [trimmed]
      i++
      while (i < lines.length) {
        var next = lines[i]
        if (!next.trim()) break
        if (/^(#{1,6})\s+/.test(next)) break
        if (/^(`{3,}|~{3,})/.test(next)) break
        if (/^>\s?/.test(next)) break
        if (/^[-*+]\s+/.test(next)) break
        if (/^\d+[.)]\s+/.test(next)) break
        if (/^(\*{3,}|-{3,}|_{3,})\s*$/.test(next.trim())) break
        pLines.push(next.replace(/\s+$/, ''))
        i++
      }
      var pEnd = i
      pushBlock('p', pStart, pEnd, inlineFormat(pLines.join('\n'), opts))
    }

    return {
      html: html.join('\n'),
      blocks: blocks,
      lineCount: lines.length || 1,
    }
  }

  MarkdownEngine.prototype.renderInto = function (el, src, opts) {
    if (!el) return null
    var result = this.render(src, opts)
    el.innerHTML = result.html
    el.setAttribute('data-clevos-md', '1')
    return result
  }

  var _engine = null
  function getEngine() {
    if (!_engine) _engine = new MarkdownEngine()
    return _engine
  }

  function lineForElement(el) {
    if (!el || !el.closest) return null
    var node = el.closest('[data-source-line]')
    if (!node) return null
    var start = parseInt(node.getAttribute('data-source-line'), 10)
    if (!isFinite(start)) return null
    var endAttr = node.getAttribute('data-source-line-end')
    var end = endAttr != null ? parseInt(endAttr, 10) : start
    return { line: start, endLine: isFinite(end) ? end : start, element: node }
  }

  function elementForLine(root, line) {
    if (!root || !line || line < 1) return null
    var nodes = root.querySelectorAll('[data-source-line]')
    var best = null
    var bestStart = -1
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i]
      var start = parseInt(n.getAttribute('data-source-line'), 10)
      var endAttr = n.getAttribute('data-source-line-end')
      var end = endAttr != null ? parseInt(endAttr, 10) : start
      if (!isFinite(start)) continue
      if (!isFinite(end)) end = start
      if (line >= start && line <= end) {
        if (start > bestStart) {
          best = n
          bestStart = start
        }
      }
    }
    return best
  }

  function createDebouncedRenderer(fn, ms) {
    var delay = ms == null ? PREVIEW_DEBOUNCE_MS : ms
    var timer = null
    var lastArgs = null
    function run() {
      timer = null
      fn.apply(null, lastArgs)
    }
    return function () {
      lastArgs = arguments
      if (timer) clearTimeout(timer)
      timer = setTimeout(run, delay)
    }
  }

  var api = {
    __clevosMdSingleton: true,
    mime: MD_MIME,
    extensions: MD_EXTS.slice(),
    previewDebounceMs: PREVIEW_DEBOUNCE_MS,
    isMarkdown: isMarkdown,
    getEngine: getEngine,
    /** Prefer this over new engines — alias to singleton. */
    createEngine: getEngine,
    render: function (src, opts) {
      return getEngine().render(src, opts)
    },
    renderInto: function (el, src, opts) {
      return getEngine().renderInto(el, src, opts)
    },
    lineMap: {
      lineForElement: lineForElement,
      elementForLine: elementForLine,
      ATTR_START: 'data-source-line',
      ATTR_END: 'data-source-line-end',
    },
    createDebouncedRenderer: createDebouncedRenderer,
    escapeHtml: escapeHtml,
    isUnsafeUrl: isUnsafeUrl,
    resolveImageUrl: resolveImageUrl,
  }

  global.clevosMarkdown = api
})(typeof window !== 'undefined' ? window : globalThis)
