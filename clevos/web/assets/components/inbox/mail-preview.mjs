const tags = new Set('a abbr article b blockquote br caption code col colgroup dd del div dl dt em figcaption figure footer h1 h2 h3 h4 h5 h6 header hr i img li main ol p pre s section small span strong sub sup table tbody td th thead tfoot tr u ul'.split(' '))
const discard = new Set('audio base embed form iframe input math meta noscript object script select style svg template textarea video'.split(' '))
const imageMimes = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif'])
const inlineProperties = ['color', 'background-color', 'font-family', 'font-size', 'font-weight', 'font-style',
  'line-height', 'text-align', 'text-decoration', 'padding', 'margin', 'border', 'border-radius', 'width', 'height']
const layout = `
  html { overscroll-behavior: contain }
  body { color: #1c2730; background: #fff; font: 1rem/1.55 system-ui, sans-serif; margin: 1rem; overflow-wrap: anywhere }
  img { max-width: 100%; height: auto }
  pre, table { display: block; max-width: 100%; overflow: auto }
  pre { white-space: pre-wrap }
  a { color: #14569c }
  a:focus-visible { outline: 2px solid #14569c; outline-offset: 2px }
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

export function preparePreview(markup, doc = document) {
  // A template's inert contents never join the live DOM.
  const template = doc.createElement('template')
  template.innerHTML = markup
  const safeDoc = doc.implementation.createHTMLDocument('Email body')
  const resources = []
  const rules = []
  const remember = (kind, url, element) => {
    if (url && resources.length < MAX_REMOTE) resources.push({ kind, url, element })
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
    if (tag === 'a') {
      const url = safeUrl(source.getAttribute('href'), ['https:', 'http:', 'mailto:'])
      if (url) {
        element.href = url
        element.target = '_blank'
        element.rel = 'noreferrer noopener'
      }
    }
    if (tag === 'img') {
      const placeholder = safeDoc.createElement('span')
      placeholder.textContent = source.getAttribute('alt') || ''
      element.alt = placeholder.textContent
      remember('image', safeUrl(source.getAttribute('src'), ['https:']), placeholder)
      parent.append(placeholder)
      return
    }
    for (const name of ['colspan', 'rowspan', 'scope', 'dir', 'lang', 'title']) {
      if (source.hasAttribute(name)) element.setAttribute(name, source.getAttribute(name))
    }
    const declarations = inlineProperties.map(name => {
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
  const meta = safeDoc.createElement('meta')
  meta.httpEquiv = 'Content-Security-Policy'
  meta.content = policy
  safeDoc.head.prepend(meta)
  addStylesheet(safeDoc, safeDoc.head, 'data:text/css,' + encodeURIComponent(layout + rules.join('\n')))
  const render = () => '<!doctype html>' + safeDoc.documentElement.outerHTML

  return {
    render,
    async load(fetchResource, current) {
      const unique = new Map()
      const tasks = resources.map(({ kind, url, element }) => async () => {
        if (!current()) return
        const key = kind + ' ' + url
        if (!unique.has(key)) unique.set(key, fetchResource(kind, url).catch(() => null))
        const asset = await unique.get(key)
        if (!current() || !asset || !/^[A-Za-z0-9+/]+={0,2}$/.test(asset.data || '')) return
        if (kind === 'image' && imageMimes.has(asset.mime)) {
          const image = safeDoc.createElement('img')
          image.alt = element.textContent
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
