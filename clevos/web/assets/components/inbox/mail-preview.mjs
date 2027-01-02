const tags = new Set('a abbr article b blockquote br caption code col colgroup dd del div dl dt em figcaption figure footer h1 h2 h3 h4 h5 h6 header hr i img li main ol p pre s section small span strong sub sup table tbody td th thead tfoot time tr u ul'.split(' '))
const discard = new Set('audio base embed form head iframe input math meta noscript object script select style svg template textarea title video'.split(' '))
const imageMimes = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif'])
const inlineProperties = ['color', 'background-color', 'font-family', 'font-size', 'font-weight', 'font-style',
  'line-height', 'text-align', 'margin-block-start', 'margin-block-end', 'padding-inline-start', 'padding-inline-end', 'text-decoration', 'padding', 'margin', 'border', 'border-radius', 'width', 'height']
const layout = `
  html { overscroll-behavior: contain }
  body { color: #1c2730; background: #fff; font: 1rem/1.55 system-ui, sans-serif; margin: 1rem; overflow-wrap: anywhere }
  img { max-width: 100%; height: auto }
  pre, table { display: block; max-width: 100%; overflow: auto }
  pre { white-space: pre-wrap }
  a { color: #14569c }
  a:focus-visible { outline: 2px solid #14569c; outline-offset: 2px }
`

const compactLayout = `
  :root {
    color-scheme: light dark;
    --mail-paper: #fafbfd;
    --mail-ink: #202a38;
    --mail-link: #15568f;
    --mail-rule: #637889;
    --mail-code: #eaf0f6;
    --mail-red: #8f2530;
    --mail-green: #235f37;
    --mail-blue: #254e86;
    --mail-purple: #634489;
    --mail-muted: #474f59;
    background: var(--mail-paper);
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --mail-paper: #111a27;
      --mail-ink: #e7edf5;
      --mail-link: #9bceff;
      --mail-rule: #9dafc2;
      --mail-code: #202c3c;
      --mail-red: #ffafb6;
      --mail-green: #9ce1b0;
      --mail-blue: #aaccff;
      --mail-purple: #ddc2ff;
      --mail-muted: #c0cbda;
    }
  }
  body {
    box-sizing: border-box;
    color: var(--mail-ink);
    background: var(--mail-paper);
    font: 1rem/1.45 system-ui, sans-serif;
    margin: 0;
  }
  .mail-reading-body, .mail-sender-header, .mail-sender-footer {
    box-sizing: border-box;
    padding: .65rem clamp(.75rem, 3vw, 1.25rem);
  }
  .mail-reading-body {
    max-inline-size: 68ch;
    margin-inline: auto;
    text-align: start;
  }
  .mail-sender-header img { max-inline-size: min(100%, 12rem); max-block-size: 2rem; object-fit: contain; }
  .mail-sender-footer { color: var(--mail-muted); font-size: .875rem; }
  time { color: var(--mail-muted); font-size: .875rem; }
  .mail-sender-footer a img { max-inline-size: 1.5rem; max-block-size: 1.5rem; object-fit: contain; }
  .mail-boundary { margin: 0; }
  .mail-reading-body > :first-child { margin-block-start: 0; }
  p, ul, ol, table, pre, blockquote, figure, dl { margin: 0 0 .55rem; }
  h1, h2, h3, h4, h5, h6 { line-height: 1.18; margin: .75rem 0 .45rem; }
  h1 { font-size: 1.4rem; }
  h2 { font-size: 1.2rem; }
  h3 { font-size: 1.08rem; }
  h4, h5, h6 { font-size: 1rem; }
  ul, ol {
    padding-inline-start: 1.4em;
    list-style-position: outside;
    text-align: start;
  }
  li { margin-block: .2em; padding-inline-start: .15em; text-align: start; }
  li::marker { color: var(--mail-muted); }
  li > :is(ul, ol) { margin-block: .2em 0; }
  li > p { margin-block-end: .2rem; }
  a { color: var(--mail-link); text-decoration: underline; }
  a:focus-visible { outline-color: var(--mail-link); }
  code, pre { background: var(--mail-code); border-radius: .2rem; }
  code { padding-inline: .2em; }
  pre { padding: .45rem .6rem; }
  pre code { padding: 0; }
  blockquote { border-inline-start: 2px solid var(--mail-rule); padding-inline-start: .65rem; }
  th, td { padding: .2rem .4rem; text-align: start; }
  th, hr { border-block-end: 1px solid var(--mail-rule); }
  hr { margin: .55rem 0; border-block-start: 0; border-inline: 0; }
`

const policy = "default-src 'none'; img-src data:; style-src data:; frame-src 'none'; form-action 'none'; base-uri 'none'"
const MAX_REMOTE = 8

function safeUrl(value, protocols) {
  const url = (value || '').trim()
  if (!url || /[\u0000-\u0020\u007f\\]/.test(url)) return ''
  try {
    const parsed = new URL(url)
    if (protocols.includes(parsed.protocol) && !parsed.username && !parsed.password) return url
  } catch {
    // Relative URLs have no trustworthy base in a message.
  }
  return ''
}

function addStylesheet(doc, head, href) {
  const link = doc.createElement('link')
  link.rel = 'stylesheet'
  link.href = href
  head.append(link)
}


const hiddenGraphics = /(?:^|[\s_-])(?:spacer|tracking|pixel|decorative|ornament)(?:$|[\s_.-])/i
const tableTags = new Set(['table', 'tbody', 'thead', 'tfoot', 'tr', 'td', 'th', 'caption'])
const trackingFile = /(?:^|\/)(?:spacer|track|tracking|pixel|clear|blank)\.(?:gif|png|webp)(?:[?#]|$)/i
const formattingTags = new Set('article blockquote br caption code dd del dl dt em figcaption figure footer h1 h2 h3 h4 h5 h6 header hr li main ol p pre section strong sub sup table tbody td th thead tfoot time tr ul'.split(' '))

function presentation(source) {
  const themeColors = {
    red: 'var(--mail-red)', green: 'var(--mail-green)', blue: 'var(--mail-blue)',
    purple: 'var(--mail-purple)', gray: 'var(--mail-muted)',
  }
  const style = source.style
  if (!style) return []
  const align = style.textAlign || source.getAttribute('align') || (source.localName === 'center' ? 'center' : '')
  const color = themeColors[style.color] ?? (/^rgb\(/.test(style.color) ? themeColors.gray : '')
  const retainSpacing = /^(p|h[1-6])$/.test(source.localName)
  const spaced = value => /^[1-9]\d*(?:\.\d+)?(?:px|em|rem|pt)$/.test(value)
  return [
    /^(center|left|right|start|end)$/.test(align) && ['text-align', align],
    color && ['color', color],
    /^(italic|oblique)$/.test(style.fontStyle) && ['font-style', 'italic'],
    /^(bold|[6-9]00)$/.test(style.fontWeight) && ['font-weight', 'bold'],
    retainSpacing && [style.marginTop, style.marginBottom].some(spaced) && ['margin-block', '.4rem'],
    retainSpacing && [style.marginLeft, style.marginRight].some(spaced) && ['padding-inline', '.4rem'],
  ].filter(Boolean)
}

function usefulImage(source) {
  const dimension = name => parseFloat(source.style?.[name] || source.getAttribute(name))
  const width = dimension('width')
  const height = dimension('height')
  if ((width <= 2 || height <= 2) || source.getAttribute('aria-hidden') === 'true' ||
      ['none', 'presentation'].includes(source.getAttribute('role'))) return false
  const hints = [source.getAttribute('class'), source.id].join(' ')
  if (hiddenGraphics.test(hints) || trackingFile.test(source.getAttribute('src') || '')) return false
  return Boolean(source.getAttribute('alt')?.trim() || source.closest('figure, article') ||
    (width >= 48 && height >= 32))
}


const proseBlocks = new Set(['p', 'div'])
const spacingBlocks = new Set(['p', 'div', 'section', 'article'])
const proseInline = ':not(span,strong,em,del,sub,sup,small)'

function finishedProse(text) {
  const words = text.match(/\p{L}[\p{L}\p{M}’'-]*/gu) || []
  return words.length >= 4 && /[.!?。！？][”’"')\]]?$/.test(text)
}

function compactEmailFlow(parent, layoutContainers) {
  for (const element of Array.from(parent.children)) {
    if (element.matches('pre, code, blockquote')) continue
    compactEmailFlow(element, layoutContainers)
    if (spacingBlocks.has(element.localName) &&
        !element.textContent.replace(/[\s\u200b\ufeff]/g, '') &&
        !element.querySelector('img, hr, table, pre, code, blockquote, a')) element.remove()
  }

  let previous = null
  let breaks = 0
  for (const child of Array.from(parent.childNodes)) {
    if (child.nodeType === 3 && !child.textContent.trim()) continue
    if (child.localName === 'br') {
      if (++breaks > 2) child.remove()
      previous = null
      continue
    }
    breaks = 0
    if (!proseBlocks.has(child.localName) || layoutContainers.has(child) || child.querySelector(proseInline)) {
      previous = null
      continue
    }
    const text = child.textContent.trim()
    if (!finishedProse(text) || child.style.textAlign) {
      previous = null
      continue
    }
    if (previous && previous.localName === child.localName &&
        previous.getAttribute('style') === child.getAttribute('style') &&
        previous.textContent.trim().length + text.length <= 250) {
      previous.append(' ', ...child.childNodes)
      child.remove()
    } else {
      previous = child
    }
  }
}


const groupClasses = new Set(['mail-sender-header', 'mail-reading-body', 'mail-sender-footer', 'mail-boundary'])
const zoneWrappers = new Set(['div', 'section', 'article', 'main'])
const headerHint = /^(?:mail|email|message)[-_]header$/i
const footerHint = /^(?:mail|email|message)[-_]footer$/i

function zoneTag(element) {
  const name = element.localName
  if (name === 'header' || name === 'footer') return name
  if (!zoneWrappers.has(name) && !tableTags.has(name)) return ''
  const role = element.getAttribute('role')
  const tokens = [element.id, ...element.classList]
  if (role === 'banner' || tokens.some(token => headerHint.test(token))) return 'header'
  if (role === 'contentinfo' || tokens.some(token => footerHint.test(token))) return 'footer'
  return ''
}

function readableChildren(container) {
  return Array.from(container.childNodes).filter(node =>
    node.nodeType === 1 || (node.nodeType === 3 && node.textContent.trim()))
}

function loneContent(node) {
  while (zoneWrappers.has(node.localName)) {
    const children = readableChildren(node)
    if (children.length !== 1) break
    node = children[0]
  }
  return node
}

function isSenderHeader(node) {
  const element = loneContent(node)
  if (element.localName === 'header') return !element.querySelector('h1, h2')
  const image = element.localName === 'img' ? element : element.querySelector?.('img:only-of-type')
  return Boolean(image && !element.textContent.trim() && /\blogo\b/i.test(image.getAttribute('alt') || ''))
}

function footerCue(node) {
  const element = loneContent(node)
  if (element.localName === 'footer') return 'explicit'
  const text = element.textContent.trim().replace(/\s+/g, ' ')
  if (/^(?:©\s*(?:copyright\s*)?\d{4}\b|copyright\s+©?\s*\d{4}\b|this (?:message|email) was sent to\b|you (?:received|are receiving) this email because\b|unsubscribe\b|manage (?:your )?(?:email|subscription) preferences\b)/i.test(text)) return 'notice'
  if (/^(?:connect with us|follow us|find us on social media)[:\s]*$/i.test(text)) return 'social'
  if (!text && (element.localName === 'img' || element.querySelector?.('img'))) return 'artwork'
  return ''
}

function compactRegions(root, doc) {
  // An email often has several nested, unstyled layout-table shells.
  let items = readableChildren(root)
  while (items.length === 1 && zoneWrappers.has(items[0].localName) &&
         !items[0].attributes.length) {
    root.replaceChildren(...items[0].childNodes)
    items = readableChildren(root)
  }
  const nodes = Array.from(root.childNodes)
  const header = items.length > 1 && isSenderHeader(items[0]) ? items[0] : null
  let firstFooter = null
  for (let i = items.length - 1; i > (header ? 1 : 0); i--) {
    const cue = footerCue(items[i])
    if (!cue) break
    if (cue === 'explicit' || cue === 'notice' || (cue === 'social' && firstFooter)) firstFooter = items[i]
  }
  const headEnd = header ? nodes.indexOf(header) + 1 : 0
  const footStart = firstFooter ? nodes.indexOf(firstFooter) : nodes.length
  let bodyStart = headEnd
  let bodyEnd = footStart
  let afterHeader = null
  let beforeFooter = null
  const bodyItems = items.slice(header ? 1 : 0, firstFooter ? items.indexOf(firstFooter) : items.length)
  const divider = existing => {
    const rule = existing || doc.createElement('hr')
    rule.className = 'mail-boundary'
    return rule
  }
  const first = bodyItems[0]
  const final = bodyItems.at(-1)
  if (header) {
    const existing = first && loneContent(first).localName === 'hr' ? loneContent(first) : null
    if (existing) bodyStart = nodes.indexOf(first) + 1
    afterHeader = divider(existing)
  }
  if (firstFooter) {
    const existing = final && (final !== first || !afterHeader) && loneContent(final).localName === 'hr'
      ? loneContent(final) : null
    if (existing) bodyEnd = nodes.indexOf(final)
    beforeFooter = divider(existing)
  }

  const region = (name, children) => {
    const element = doc.createElement('section')
    element.className = name
    element.append(...children)
    return element
  }
  root.replaceChildren(
    ...(header ? [region('mail-sender-header', nodes.slice(0, headEnd)), afterHeader] : []),
    region('mail-reading-body', nodes.slice(bodyStart, bodyEnd)),
    ...(firstFooter ? [beforeFooter, region('mail-sender-footer', nodes.slice(footStart))] : []),
  )
}


const stepContainers = new Set(['article', 'body', 'center', 'div', 'main', 'section', 'table', 'tbody', 'td', 'tr'])

function layoutTable(table) {
  return !table || ['none', 'presentation'].includes(table.getAttribute('role')) ||
    !table.querySelector('th, caption, [scope], [headers]')
}

function stepVisible(node) {
  return node?.nodeType === 1 && !node.hasAttribute('hidden') && node.getAttribute('aria-hidden') !== 'true' &&
    node.style?.display !== 'none' && node.style?.visibility !== 'hidden'
}

function stepNumber(node) {
  if (!stepVisible(node) || !node.matches('b, center, div, p, span, strong, td, tr') ||
      node.querySelector('a, audio, code, img, input, ol, svg, time, ul, video')) return null
  const number = node.textContent.trim().match(/^([1-9]\d?)[.)]?$/)
  return number ? Number(number[1]) : null
}

function hasStepLink(block) {
  if (block.nodeType !== 1) return false
  const links = block.matches('a[href]') ? [block] : Array.from(block.querySelectorAll('a[href]'))
  return links.some(link => Boolean(safeUrl(link.getAttribute('href'), ['https:', 'http:', 'mailto:'])))
}

function stepContent(node) {
  return stepVisible(node) &&
    node.matches('a, b, center, div, h1, h2, h3, h4, h5, h6, p, span, strong, td, tr') &&
    !zoneTag(node) && !node.querySelector('footer, header, hr') && !footerCue(node) &&
    Array.from(node.querySelectorAll('table')).every(layoutTable)
}

function stepTitle(node) {
  if (!stepContent(node)) return false
  const text = node.textContent.trim()
  return text.length >= 5 && text.length <= 180 && /\p{L}/u.test(text) && stepNumber(node) === null
}

function wrappedStep(node) {
  if (!stepVisible(node) || !stepContainers.has(node.localName) || zoneTag(node)) return null
  let shell = node
  let children = readableChildren(shell)
  while (children.length === 1 && stepContainers.has(children[0].localName) &&
         stepVisible(children[0]) && !zoneTag(children[0]) && layoutTable(children[0].closest('table'))) {
    shell = children[0]
    children = readableChildren(shell)
  }
  const [marker, ...content] = children
  const number = stepNumber(marker)
  if (number === null) return null
  const title = content[0]
  const evidence = content.length > 0 && stepTitle(title) && content.every(stepContent) &&
    (content.some(hasStepLink) ||
      (content.length > 1 && title.matches('h1,h2,h3,h4,h5,h6,strong,[role="heading"]')))
  return { number, kind: 'wrapped', shape: node.localName + ':' + shell.localName, content: evidence ? content : [] }
}

function stepAt(nodes, index) {
  const node = nodes[index]
  const number = stepNumber(node)
  if (number === null) {
    const wrapped = wrappedStep(node)
    return wrapped ? { ...wrapped, end: index + 1 } : null
  }

  const shape = node.localName
  const incomplete = { number, kind: 'flat', shape, content: [], end: index + 1 }
  const title = nodes[index + 1]
  if (!title || !stepTitle(title) || hasStepLink(title)) return incomplete
  const content = [title]
  for (let at = index + 2; at < Math.min(nodes.length, index + 6); at++) {
    const block = nodes[at]
    if (!stepContent(block) || stepNumber(block) !== null) break
    content.push(block)
    // A detached action link identifies the end of the step, so the following
    // paragraph or footer remains in its original position.
    const link = block.matches('a[href]') ? block : block.querySelector('a[href]')
    if (link && hasStepLink(block) && link.textContent.trim() === block.textContent.trim()) {
      return { ...incomplete, content, end: at + 1 }
    }
  }
  return incomplete
}

function emailStepGroups(source) {
  if (source.nodeType === 1 && (!stepContainers.has(source.localName) || zoneTag(source) ||
      source.closest('ul, ol, header, footer, blockquote, pre, code') || !layoutTable(source.closest('table')))) {
    return []
  }
  const nodes = readableChildren(source)
  const groups = []
  let index = 0
  while (index < nodes.length - 1) {
    const first = stepAt(nodes, index)
    if (!first) {
      index++
      continue
    }
    const steps = [first]
    let end = first.end
    let next
    while (end < nodes.length && (next = stepAt(nodes, end))) {
      steps.push(next)
      end = next.end
    }
    if (steps.length >= 2 && steps.every((step, offset) => step.content.length &&
        step.kind === first.kind && step.shape === first.shape && step.number === first.number + offset)) {
      groups.push({ first: nodes[index], consumed: new Set(nodes.slice(index, end)), steps })
    }
    index = end
  }
  return groups
}

// Build the compact reading view from an inert HTML document.
export function convertHtmlMail(markup, doc = document) {
  const source = doc.createElement('template')
  source.innerHTML = markup
  const output = doc.createElement('template')
  // Elements created by the template document cannot start image requests.
  const inert = output.content.ownerDocument
  const layoutContainers = new WeakSet()
  const aliases = { b: 'strong', i: 'em', s: 'del', center: 'div', font: 'span' }

  function copy(element, parent, depth = 0) {
    if (depth > 60) return
    if (element.nodeType === 3) {
      parent.append(inert.createTextNode(element.textContent))
      return
    }
    const name = element.localName
    if (!name || discard.has(name) || element.hasAttribute('hidden') ||
        element.style?.display === 'none' || element.style?.visibility === 'hidden') return
    let tag = Object.hasOwn(aliases, name) ? aliases[name] : name
    if (tableTags.has(tag)) {
      const table = element.closest('table')
      if (layoutTable(table)) tag = 'div'
    }
    tag = zoneTag(element) || tag
    if (!(formattingTags.has(tag) || ['a', 'img', 'div', 'span'].includes(tag))) tag = 'div'
    const result = inert.createElement(tag)
    if (tag === 'div' && tableTags.has(name)) layoutContainers.add(result)
    const hints = presentation(element)
    for (const [property, value] of hints) result.style.setProperty(property, value)
    if (tag === 'a') {
      const href = safeUrl(element.getAttribute('href'), ['http:', 'https:', 'mailto:'])
      if (href) result.setAttribute('href', href)
    }
    if (tag === 'img') {
      const alt = (element.getAttribute('alt') || '').trim()
      const src = element.getAttribute('src') || ''
      if (!usefulImage(element) || !(cidKey(src) || safeUrl(src, ['https:']))) {
        if (alt && !trackingFile.test(src)) parent.append(inert.createTextNode(alt))
        return
      }
      result.setAttribute('alt', alt)
      result.setAttribute('src', src)
    }
    for (const attr of ['dir', 'lang']) {
      if (element.hasAttribute(attr)) result.setAttribute(attr, element.getAttribute(attr))
    }
    if (tag === 'time' && element.hasAttribute('datetime')) {
      result.setAttribute('datetime', element.getAttribute('datetime'))
    }
    if (tag === 'td' || tag === 'th') {
      for (const attr of ['colspan', 'rowspan', 'scope']) {
        if (element.hasAttribute(attr)) result.setAttribute(attr, element.getAttribute(attr))
      }
    }
    copyListNumber(element, result)
    parent.append(result)
    copyChildren(element, result, depth + 1)
  }

  function copyChildren(sourceNode, parent, depth) {
    const groups = emailStepGroups(sourceNode)
    let groupIndex = 0
    let skip = null
    for (const child of sourceNode.childNodes) {
      if (skip?.has(child)) continue
      const group = groups[groupIndex]
      if (child !== group?.first) {
        copy(child, parent, depth)
        continue
      }
      const list = inert.createElement('ol')
      if (group.steps[0].number !== 1) list.start = group.steps[0].number
      for (const step of group.steps) {
        const item = inert.createElement('li')
        for (const content of step.content) copy(content, item, depth + 1)
        list.append(item)
      }
      parent.append(list)
      skip = group.consumed
      groupIndex++
    }
  }

  copyChildren(source.content, output.content, 0)
  compactEmailFlow(output.content, layoutContainers)
  compactRegions(output.content, inert)
  return output.innerHTML
}

function copyListNumber(source, target) {
  const attribute = target.localName === 'ol' ? 'start' : target.localName === 'li' ? 'value' : null
  const value = attribute && source.getAttribute(attribute)
  if (value && /^-?\d{1,6}$/.test(value)) target.setAttribute(attribute, value)
}

function cidKey(src) {
  if (!/^cid:/i.test(src)) return ''
  try {
    return decodeURIComponent(src.slice(4)).replace(/^<|>$/g, '')
  } catch {
    return ''
  }
}

function imageData(asset) {
  return asset && imageMimes.has(asset.mime) && typeof asset.data === 'string' &&
    asset.data.length <= 1_400_000 && /^[A-Za-z0-9+/]+={0,2}$/.test(asset.data)
    ? 'data:' + asset.mime + ';base64,' + asset.data : ''
}

export function preparePreview(markup, doc = document, images = {}, { compact = false } = {}) {
  // A template's inert contents never join the live DOM.
  const template = doc.createElement('template')
  template.innerHTML = markup
  const safeDoc = doc.implementation.createHTMLDocument('Email body')
  const resources = []
  const rules = []
  const remember = (kind, url, element, alt) => {
    if (url && resources.length < MAX_REMOTE) resources.push({ kind, url, element, alt })
  }

  function copy(source, parent, depth = 0) {
    if (depth > 60) return
    if (source.nodeType === 3) {
      parent.append(safeDoc.createTextNode(source.textContent))
      return
    }
    const tag = source.localName
    if (!tag || discard.has(tag)) return
    if (tag === 'link') {
      if ((source.getAttribute('rel') || '').toLowerCase().split(/\s+/).includes('stylesheet')) {
        remember('stylesheet', safeUrl(source.getAttribute('href'), ['https:']), null)
      }
      return
    }
    if (!tags.has(tag)) {
      for (const child of source.childNodes) copy(child, parent, depth + 1)
      return
    }
    const element = safeDoc.createElement(tag)
    if (compact && (tag === 'section' || tag === 'hr') && groupClasses.has(source.className)) {
      element.className = source.className
    }
    if (tag === 'a') {
      const url = safeUrl(source.getAttribute('href'), ['https:', 'http:', 'mailto:'])
      if (url) {
        element.href = url
        element.target = '_blank'
        element.rel = 'noreferrer noopener'
      }
    }
    if (tag === 'img') {
      const src = source.getAttribute('src') || ''
      const cid = cidKey(src)
      const data = cid && Object.hasOwn(images, cid) && imageData(images[cid])
      const alt = source.getAttribute('alt') || ''
      if (data) {
        element.alt = alt
        element.src = data
        parent.append(element)
      } else {
        const placeholder = safeDoc.createElement('span')
        placeholder.textContent = alt || (cid ? 'Embedded image unavailable' : 'Remote image')
        remember('image', safeUrl(src, ['https:']), placeholder, alt)
        parent.append(placeholder)
      }
      return
    }
    for (const name of ['colspan', 'rowspan', 'scope', 'dir', 'lang', 'title', 'datetime']) {
      if (source.hasAttribute(name)) element.setAttribute(name, source.getAttribute(name))
    }
    copyListNumber(source, element)
    const declarations = inlineProperties.map(name => {
      // In the reading view, keep list markers and wrapped lines aligned together.
      if (compact && name === 'text-align' && source.closest('ul, ol')) return ''
      const value = source.style?.getPropertyValue(name)
      return value && !/[{};<>\\]/.test(value) && !/url\s*\(/i.test(value) ? name + ':' + value : ''
    }).filter(Boolean)
    if (declarations.length) {
      element.id = 'mail-style-' + rules.length
      rules.push('#' + element.id + '{' + declarations.join(';') + '}')
    }
    parent.append(element)
    for (const child of source.childNodes) copy(child, element, depth + 1)
  }

  for (const child of template.content.childNodes) copy(child, safeDoc.body)
  if (compact && !safeDoc.body.querySelector(':scope > .mail-reading-body')) {
    const reading = safeDoc.createElement('section')
    reading.className = 'mail-reading-body'
    reading.append(...safeDoc.body.childNodes)
    safeDoc.body.append(reading)
  }
  const meta = safeDoc.createElement('meta')
  meta.httpEquiv = 'Content-Security-Policy'
  meta.content = policy
  safeDoc.head.prepend(meta)
  addStylesheet(safeDoc, safeDoc.head, 'data:text/css,' + encodeURIComponent(layout + (compact ? compactLayout : '') + rules.join('\n')))
  const render = () => '<!doctype html>' + safeDoc.documentElement.outerHTML

  return {
    render,
    excerpt() {
      const fragment = doc.createDocumentFragment()
      for (const child of safeDoc.body.childNodes) fragment.append(doc.importNode(child, true))
      for (const link of fragment.querySelectorAll('a')) link.removeAttribute('href')
      return fragment
    },
    async load(fetchResource, current) {
      const unique = new Map()
      const tasks = resources.map(({ kind, url, element, alt }) => async () => {
        if (!current()) return
        const key = kind + ' ' + url
        if (!unique.has(key)) unique.set(key, fetchResource(kind, url).catch(() => null))
        const asset = await unique.get(key)
        if (!current() || !asset || !/^[A-Za-z0-9+/]+={0,2}$/.test(asset.data || '')) return
        if (kind === 'image' && imageMimes.has(asset.mime)) {
          const image = safeDoc.createElement('img')
          image.alt = alt
          image.src = 'data:' + asset.mime + ';base64,' + asset.data
          element.replaceWith(image)
        } else if (kind === 'stylesheet' && asset.mime === 'text/css') {
          addStylesheet(safeDoc, safeDoc.head, 'data:text/css;base64,' + asset.data)
        }
      })
      // A message cannot trigger more than four simultaneous resource requests.
      for (let i = 0; current() && i < tasks.length; i += 4) {
        await Promise.all(tasks.slice(i, i + 4).map(task => task()))
      }
      return render()
    },
  }
}
