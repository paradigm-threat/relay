import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { resolve, extname } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../', import.meta.url)).replace(/\/$/, '')
const server = createServer(async (req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname
  const file = resolve(root, '.' + (path.endsWith('/') ? path + 'index.html' : path))
  if (!file.startsWith(root + '/')) return res.writeHead(404).end()
  try {
    const bytes = await readFile(file)
    const type = { '.html': 'text/html', '.css': 'text/css', '.mjs': 'text/javascript', '.js': 'text/javascript' }[extname(file)]
    res.setHeader('Content-Type', type || 'application/octet-stream')
    if (path === '/inbox/' && process.env.INBOX_TEST_CSP) {
      res.setHeader('Content-Security-Policy', process.env.INBOX_TEST_CSP)
    }
    res.end(bytes)
  } catch {
    res.writeHead(404).end()
  }
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')

const profile = await mkdtemp(resolve(tmpdir(), 'inbox-remember-chrome-'))
const chrome = spawn(process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  '--headless', '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
  '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', '--no-proxy-server',
  '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank',
], { stdio: 'ignore' })

async function until(fn) {
  for (let i = 0; i < 100; i++) {
    const value = await fn()
    if (value) return value
    await sleep(100)
  }
  throw new Error('Timed out waiting for ' + fn.toString())
}

let ws
try {
  const port = await until(async () => (await readFile(profile + '/DevToolsActivePort', 'utf8').catch(() => '')).split('\n')[0])
  const targets = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json()
  ws = new WebSocket(targets.find(item => item.type === 'page').webSocketDebuggerUrl)
  await once(ws, 'open')
  const pending = new Map()
  const frameSessions = new Set()
  let next = 0
  ws.addEventListener('message', event => {
    const msg = JSON.parse(event.data)
    if (msg.method === 'Target.attachedToTarget' && msg.params.targetInfo.type === 'iframe') {
      frameSessions.add(msg.params.sessionId)
    }
    if (msg.method === 'Target.detachedFromTarget') frameSessions.delete(msg.params.sessionId)
    const waiter = pending.get(msg.id)
    if (!waiter) return
    pending.delete(msg.id)
    if (msg.error) waiter.reject(msg.error)
    else waiter.resolve(msg.result)
  })
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const id = ++next
    pending.set(id, { resolve, reject })
    ws.send(JSON.stringify({ id, method, params, sessionId }))
  })
  const evaluate = async expr => {
    const expression = '(() => { const r = document.querySelector("clevos-inbox")?.shadowRoot; return (' + expr + ') })()'
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, returnByValue: true })
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text)
    return result.value
  }

  const fixture = () => {
    Object.defineProperty(navigator, 'platform', { value: 'MacIntel' })
    window.fixtureCalls = []
    window.mcpCalls = []
    const nativeFetch = window.fetch.bind(window)
    window.fetch = async (input, init = {}) => {
      const url = String(input)
      if (!url.includes('/mcp')) return nativeFetch(input, init)
      let body = {}
      try { body = JSON.parse(init.body || '{}') } catch { body = {} }
      const tool = body.params?.name || body.tool
      if (tool) window.mcpCalls.push(tool)
      const snapshot = { nodes: [{ host: 'pub1.relaygateway.net', healthy: true }], services: [] }
      if (body.jsonrpc || body.method === 'tools/call') {
        const structured = tool === 'list_mcp_services'
          ? { ok: true, services: [{ id: 'relay', label: 'Relay fixture', endpoint: 'https://relay.example/mcp', authentication: 'anonymous', tools: ['list_fixture'] }] }
          : tool === 'list_mcp_service_tools'
            ? { ok: true, service_id: 'relay', source: 'live', count: 1, updated_at: '2026-12-24T12:00:00Z', tools: [{ name: 'list_fixture', description: 'Fixture command', access: 'public' }] }
          : tool === 'fleet_snapshot'
            ? { ok: true, snapshot }
          : tool === 'fleet_actions'
            ? { ok: true, drifting: false, fleet_status: 'ok', nodes: [{ fqdn: 'pub1.relaygateway.net', healthy: true, role: 'publisher', state: 'ok' }], services: [], actions: [], plan: [], pending: null }
          : tool === 'mesh_log'
            ? { ok: true, log: [{ nick: 'relay', text: 'fixture mesh' }] }
            : { ok: false, error: 'fixture' }
        return new Response(JSON.stringify({
          jsonrpc: '2.0', id: 1, result: { structuredContent: structured, isError: structured.ok === false },
        }), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }
      if (tool === 'fleet_snapshot') {
        return new Response(JSON.stringify({ ok: true, snapshot }), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }
      if (tool === 'mesh_log') {
        return new Response(JSON.stringify({ ok: true, lines: ['fixture mesh'] }), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }
      return nativeFetch(input, init)
    }
    window.__TAURI__ = { core: { invoke: async (command, { request }) => {
      const { operation } = request
      window.fixtureCalls.push(operation)
      if (operation === 'approve_totp') window.fixtureTotpApproved = true
      const remembered = sessionStorage.getItem('fixture-remembered')
      const session = { ok: true, access_token: 'short-lived', role: 'inbox_mail_reader', expires_in: 3600, mail_mark_read: true, mail_mark_unread: true, sessions: [
          { access_token: 'short-lived', role: 'inbox_mail_reader', mail_mark_read: true, mail_mark_unread: true },
          { access_token: 'fleet-token', role: 'fleet_manager' },
        ] }
      let data = {
        resume: remembered === 'true' ? session : {
          ok: false, error: remembered === 'revoked' ? 'remembered_mac_unavailable' : 'no_remembered_mac',
        },
        passkey_begin: { ok: true, challenge_id: 'a1b2c3', request_proof: 'x'.repeat(43) },
        passkey_status: { ok: true, status: window.fixtureTotpApproved ? 'passkey_approved' : 'awaiting_passkey', allowed_by: window.fixtureTotpApproved ? 'relay-admin' : null },
        approve_totp: { ok: true, challenge_id: 'a1b2c3', status: 'passkey_approved', allowed_by: 'relay-admin' },
        mailbox_list: { ok: true, messages: [
          { id: 'one', subject: 'Fixture mail', from: 'Sender fixture', recipient: 'reader@example.test', unread: true },
          ...Array.from({ length: 45 }, (_, i) => ({
            id: 'extra-' + i, subject: 'Additional inbox message ' + i, from: 'Fixture sender',
          })),
        ] },
        mailbox_read: { ok: true, message: {
          id: request.id, body: 'Plain fixture\n'.repeat(90),
          html: '<p>HTML fixture<img src="https://media.example.test/picture.png" alt="Fixture image"></p>' +
            '<link rel="stylesheet" href="https://media.example.test/layout.css"><script>sender script</script>' +
            '<p>More message body</p>'.repeat(90),
        } },
        mailbox_mark_read: { ok: true, id: request.id?.split(':2,')[0] + ':2,S', unread: false },
        mailbox_mark_unread: { ok: true, id: request.id?.split(':2,')[0] + ':2,', unread: true },
        mailbox_asset: { ok: true, mime: request.kind === 'image' ? 'image/png' : 'text/css',
          data: request.kind === 'image'
            ? 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9xkAAAAASUVORK5CYII='
            : 'cCB7IGNvbG9yOiByZWQ7IH0=' },
        forget: { ok: true, relay_revoked: true },
      }[operation]
      if (operation === 'redeem') {
        if (!request.remember_mac) throw new Error('Expected default-on remembering')
        sessionStorage.setItem('fixture-remembered', 'true')
        data = { ...session, expires_in: 0.2, remembered_mac: true }
      }
      if (operation === 'forget') sessionStorage.removeItem('fixture-remembered')
      if (!data || command !== 'inbox_request') throw new Error('Unexpected fixture request')
      return { status: 200, body: JSON.stringify({
        jsonrpc: '2.0', id: 1, result: { structuredContent: data, isError: !data.ok },
      }) }
    } } }
  }

  await send('Page.enable')
  const viewport = (width, height) => send('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor: 1, mobile: false,
  })
  await viewport(1000, 620)
  await send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true })
  await send('Page.addScriptToEvaluateOnNewDocument', { source: '(' + fixture.toString() + ')()' })
  await send('Page.navigate', { url: 'http://127.0.0.1:' + server.address().port + '/inbox/' })
  await until(() => evaluate('r?.querySelector("#remember")?.checked && window.fixtureCalls.includes("resume")'))
  assert.equal(await evaluate('r.querySelector("#remember-option").hidden'), false)
  assert.equal(await evaluate('r.querySelector("#tab-inbox").textContent'), 'Inbox')
  assert.equal(await evaluate('r.querySelector(".window-title").textContent'), 'Inbox & Fleet Manager')
  assert.equal(await evaluate('r.querySelector("#tab-mcp").textContent'), 'MCP')
  assert.equal(await evaluate('r.querySelector("#tab-fleet").textContent'), 'Fleet')
  assert.equal(await evaluate('r.querySelector("#tab-settings").textContent'), 'Settings')
  assert.equal(await evaluate('getComputedStyle(r.querySelector("#tab-inbox")).borderRadius'), '6px 6px 0px 0px')
  assert.equal(await evaluate('r.querySelector(".connect").hidden'), false)
  assert.equal(await evaluate('!!r.querySelector("#public-reads")'), false)
  assert.equal(await evaluate('r.querySelector("#view-inbox").textContent.includes("Relay fixture")'), false)
  assert.equal(await evaluate('!!r.querySelector("[data-window=close]")'), true)
  assert.match(await evaluate('r.querySelector(".reader").getAttribute("aria-label")'), /Authentication/)
  assert.match(await evaluate('r.querySelector(".connect").textContent'), /Connect with a passkey or authenticator/)
  assert.equal(await evaluate('[...r.querySelectorAll("#grant-list input")].every(box => box.checked)'), true)
  assert.equal(await evaluate('r.querySelectorAll("#grant-list input").length'), 4)
  await evaluate('r.querySelector("#tab-mcp").click()')
  await until(() => evaluate('r.querySelector("#mcp-endpoints").textContent.includes("Relay fixture")'))
  await until(() => evaluate('r.querySelector("#mcp-commands").textContent.includes("list_fixture")'))
  assert.match(await evaluate('r.querySelector("#mcp-command-status").textContent'), /1 commands/)
  assert.equal(await evaluate('r.querySelector("#view-mcp").hidden'), false)
  const mcpCallsAfterOpen = await evaluate('window.mcpCalls.length')
  await evaluate('r.querySelector("#tab-inbox").click()')
  assert.equal(await evaluate('r.querySelector("#view-inbox").hidden'), false)
  await sleep(16000)
  assert.equal(await evaluate('window.mcpCalls.length'), mcpCallsAfterOpen)
  await evaluate('r.querySelector("#tab-fleet").click()')
  await until(() => evaluate('r.querySelector("#fleet-nodes").textContent.includes("pub1.relaygateway.net")'))
  assert.equal(await evaluate('r.querySelector("#view-fleet").hidden'), false)
  assert.equal(await evaluate('!!r.querySelector("#view-fleet textarea, #view-fleet [contenteditable]")'), false)
  assert.match(await evaluate('r.querySelector("#fleet-log").textContent'), /fixture mesh/)
  assert.match(await evaluate('r.querySelector("#fleet-auth").textContent'), /Account/)
  await evaluate('r.querySelector("#tab-settings").click()')
  assert.match(await evaluate('r.querySelector("#settings-panel").textContent'), /Mark as read when opened/)
  assert.equal(await evaluate('r.querySelector("#settings-panel h2")?.textContent || ""'), 'Fleet session')
  assert.equal(await evaluate('!!r.querySelector("#fleet-session clevos-signin")'), false)
  await evaluate('r.querySelector("#tab-inbox").click()')
  assert.equal(await evaluate('r.querySelector("#view-inbox").hidden'), false)
  await send('Accessibility.enable')
  const ax = await send('Accessibility.getFullAXTree')
  assert.ok(ax.nodes.some(node => node.role?.value === 'checkbox' && node.name?.value === 'Remember this Mac'))
  await until(() => evaluate('r.querySelector("[data-action=passkey]").getAttribute("aria-disabled") === "false"'))
  await send('Page.bringToFront')
  await evaluate('r.querySelector("[data-action=passkey]").click()')
  await until(() => evaluate('r.activeElement?.id === "totp-code"'))
  assert.equal(await evaluate('r.querySelector("#passkey-link").href'), 'https://api.clevertree.chat/approve/a1b2c3')
  assert.equal(await evaluate('r.querySelector(".connect").hidden'), false)
  assert.equal(await evaluate('r.querySelector("#passkey-request").hidden'), false)
  assert.equal(await evaluate('localStorage.getItem("clevos.inbox.account.v1")'), null)
  assert.equal(await evaluate('r.querySelector("#totp-account").value'), '')
  await evaluate('(r.querySelector("#totp-account").focus(), r.querySelector("#totp-account").value = "relay-admin", r.querySelector("#totp-code").value = "12", true)')
  const statusChecksBeforePoll = await evaluate('window.fixtureCalls.filter(call => call === "passkey_status").length')
  await until(() => evaluate('window.fixtureCalls.filter(call => call === "passkey_status").length > ' + statusChecksBeforePoll))
  assert.equal(await evaluate('r.activeElement?.id'), 'totp-account')
  assert.equal(await evaluate('r.querySelector("#totp-account").disabled'), false)
  assert.equal(await evaluate('r.querySelector("#totp-code").disabled'), false)
  assert.equal(await evaluate('r.querySelector("#totp-account").value'), 'relay-admin')
  assert.equal(await evaluate('r.querySelector("#totp-code").value'), '12')
  assert.equal(await evaluate('r.querySelector(".status").textContent'), 'Waiting for approval. Inbox will connect automatically.')
  await evaluate('(r.querySelector("#totp-code").value = "123456", r.querySelector("#totp-approve").requestSubmit(), true)')
  await until(() => evaluate('window.fixtureCalls.filter(call => call === "mailbox_list").length === 2'))
  const pairingCalls = await evaluate('window.fixtureCalls')
  assert.equal(pairingCalls[0], 'resume')
  assert.equal(pairingCalls[1], 'passkey_begin')
  assert.ok(pairingCalls.includes('approve_totp'))
  assert.ok(pairingCalls.includes('redeem'))
  assert.equal(pairingCalls.at(-1), 'mailbox_list')
  await send('Page.reload')
  await until(() => evaluate('r?.querySelector(".rows").textContent.includes("Fixture mail")'))
  assert.deepEqual(await evaluate('window.fixtureCalls'), ['resume', 'mailbox_list'])
  await evaluate('r.querySelector(".rows button").click()')
  await until(() => evaluate('r.querySelector("iframe")?.srcdoc.includes("HTML fixture")'))
  assert.equal(await evaluate('r.querySelector("#remote-content").checked'), false)
  assert.equal(await evaluate('r.querySelector("iframe").srcdoc.includes("sender script")'), false)
  assert.equal(await evaluate('r.querySelector("iframe").srcdoc.includes("media.example.test")'), false)
  assert.equal(await evaluate('window.fixtureCalls.includes("mailbox_asset")'), false)
  await until(async () => {
    const child = (await send('Page.getFrameTree')).frameTree.childFrames
      ?.find(({ frame }) => frame.url === 'about:srcdoc')
    const evaluateBody = { expression: 'document.body?.innerText', returnByValue: true }
    if (child) {
      const { executionContextId } = await send('Page.createIsolatedWorld', {
        frameId: child.frame.id, worldName: 'verify-mail-frame',
      })
      const frameText = await send('Runtime.evaluate', { ...evaluateBody, contextId: executionContextId })
      return frameText.result.value?.includes('HTML fixture')
    }
    for (const sessionId of frameSessions) {
      const frameText = await send('Runtime.evaluate', evaluateBody, sessionId).catch(() => null)
      if (frameText?.result.value?.includes('HTML fixture')) return true
    }
    return false
  })
  assert.equal(await evaluate('r.querySelector(".bar") === null && !!r.querySelector(".filters .actions")'), true)
  assert.equal(await evaluate('r.querySelector(".connect").hidden'), true)
  const headerTop = await evaluate('r.querySelector(".filters").getBoundingClientRect().top')
  const toolbarTop = await evaluate('r.querySelector(".reader-actions").getBoundingClientRect().top')
  assert.doesNotMatch(await evaluate('r.querySelector(".detail").textContent'), /Fixture mail|Sender fixture|reader@example.test/)
  assert.ok(await evaluate('r.querySelector(".mark-read").getBoundingClientRect().left > r.querySelector(".preview-format").getBoundingClientRect().left'))
  assert.equal(await evaluate('document.scrollingElement.scrollHeight === document.scrollingElement.clientHeight'), true)
  assert.equal(await evaluate('r.querySelector(".messages").scrollHeight > r.querySelector(".messages").clientHeight'), true)
  assert.equal(await evaluate('r.querySelector(".message-preview").scrollHeight === r.querySelector(".message-preview").clientHeight'), true)
  await evaluate('r.querySelector(".messages").scrollTop = 240')
  assert.equal(await evaluate('r.querySelector(".filters").getBoundingClientRect().top'), headerTop)
  assert.equal(await evaluate('r.querySelector(".reader-actions").getBoundingClientRect().top'), toolbarTop)

  await until(async () => {
    const scroll = {
      expression: 'window.scrollTo(0, 240); window.scrollY',
      returnByValue: true,
    }
    const child = (await send('Page.getFrameTree')).frameTree.childFrames
      ?.find(({ frame }) => frame.url === 'about:srcdoc')
    if (child) {
      const { executionContextId } = await send('Page.createIsolatedWorld', {
        frameId: child.frame.id, worldName: 'verify-mail-frame',
      })
      return (await send('Runtime.evaluate', { ...scroll, contextId: executionContextId })).result.value > 0
    }
    for (const sessionId of frameSessions) {
      const scrolled = await send('Runtime.evaluate', scroll, sessionId).catch(() => null)
      if (scrolled?.result.value > 0) return true
    }
    return false
  })
  assert.equal(await evaluate('r.querySelector(".messages").scrollTop'), 240)
  assert.equal(await evaluate('r.querySelector(".reader-actions").getBoundingClientRect().top'), toolbarTop)

  await evaluate('r.querySelector(".preview-format").click()')
  assert.equal(await evaluate('r.activeElement.className'), 'preview-format')
  await evaluate('r.querySelector(".message-preview").scrollTop = 200')
  assert.equal(await evaluate('r.querySelector(".message-preview").scrollTop'), 200)
  assert.equal(await evaluate('r.querySelector(".messages").scrollTop'), 240)
  assert.equal(await evaluate('r.querySelector(".filters").getBoundingClientRect().top'), headerTop)
  await evaluate('r.querySelector(".preview-format").click()')
  await send('Page.bringToFront')
  await evaluate('r.querySelector("#tab-settings").focus()')
  assert.equal(await evaluate('r.activeElement.id'), 'tab-settings')
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 })
  await until(() => evaluate('!r.querySelector("#view-settings").hidden'))
  for (const id of ['remote-content', 'auto-read']) {
    const size = await evaluate(`(() => {
      const input = r.getElementById(${JSON.stringify(id)})
      const zoomBase = parseFloat(getComputedStyle(document.documentElement).fontSize)
      const { width, height } = input.getBoundingClientRect()
      const labelHeight = input.closest('label').getBoundingClientRect().height
      return { width, height, labelHeight, zoomBase }
    })()`)
    assert.equal(size.width, size.zoomBase)
    assert.equal(size.height, size.zoomBase)
    assert.ok(size.labelHeight >= 24)
  }
  await evaluate('r.querySelector("#remote-content").focus()')
  await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 })
  assert.equal(await evaluate('r.activeElement.id'), 'remote-content')
  await until(() => evaluate('r.querySelector("iframe")?.srcdoc.includes("data:image/png;base64,")'))
  assert.equal(await evaluate('window.fixtureCalls.filter(call => call === "mailbox_asset").length'), 2)
  await send('Page.reload')
  await until(() => evaluate('r?.querySelector(".rows").textContent.includes("Fixture mail")'))
  assert.equal(await evaluate('r.querySelector("#remote-content").checked'), true)
  await evaluate('r.querySelector("#tab-settings").click()')
  await evaluate('r.querySelector("#remote-content").click()')
  await evaluate('r.querySelector("#tab-inbox").click()')
  await evaluate('r.querySelector(".rows button").click()')
  await until(() => evaluate('r.querySelector("iframe")?.srcdoc.includes("HTML fixture")'))
  assert.equal(await evaluate('window.fixtureCalls.includes("mailbox_asset")'), false)
  await evaluate('r.querySelector(".mark-read").focus()')
  await evaluate('r.querySelector(".mark-read").click()')
  await until(() => evaluate('r.querySelector(".mark-read").textContent === "Mark as unread"'))
  assert.equal(await evaluate('r.activeElement.className'), 'mark-read')
  assert.equal(await evaluate('r.querySelector(".rows button").dataset.messageId'), 'one:2,S')
  assert.equal(await evaluate('r.querySelector(".rows button .state").textContent'), 'Read')
  assert.equal(await evaluate('window.fixtureCalls.filter(call => call === "mailbox_mark_read").length'), 1)
  assert.equal(await evaluate('r.querySelector("#auto-read").checked'), false)
  await evaluate('r.querySelector(".mark-read").click()')
  await until(() => evaluate('r.querySelector(".mark-read").textContent === "Mark as read"'))
  assert.equal(await evaluate('r.querySelector(".rows button .state").textContent'), 'Unread')
  assert.equal(await evaluate('window.fixtureCalls.filter(call => call === "mailbox_mark_read").length'), 1)
  await viewport(400, 580)
  await until(() => evaluate('getComputedStyle(r.querySelector(".messages")).display === "none"'))
  assert.equal(await evaluate('document.scrollingElement.scrollHeight === document.scrollingElement.clientHeight'), true)
  assert.equal(await evaluate('r.querySelector(".back").getClientRects().length > 0'), true)
  await evaluate('r.querySelector(".back").click()')
  assert.equal(await evaluate('r.activeElement.dataset.messageId'), 'one:2,')
  assert.equal(await evaluate('getComputedStyle(r.querySelector(".reader")).display'), 'none')
  assert.equal(await evaluate('document.scrollingElement.scrollHeight === document.scrollingElement.clientHeight'), true)
  await evaluate('r.querySelector("#tab-settings").click()')
  await evaluate('r.querySelector("#auto-read").click()')
  await evaluate('r.querySelector("#tab-inbox").click()')
  await send('Page.reload')
  await until(() => evaluate('r?.querySelector(".rows").textContent.includes("Fixture mail")'))
  assert.equal(await evaluate('r.querySelector("#auto-read").checked'), true)
  assert.equal(await evaluate('window.fixtureCalls.includes("mailbox_mark_read")'), false)
  await evaluate('r.querySelector(".rows button").click()')
  await until(() => evaluate('r.querySelector(".rows button .state").textContent === "Read"'))
  assert.equal(await evaluate('window.fixtureCalls.filter(call => call === "mailbox_mark_read").length'), 1)
  await evaluate('r.querySelector("#tab-settings").click()')
  await evaluate('r.querySelector("[data-action=disconnect]").click()')
  await until(() => evaluate('window.fixtureCalls.includes("forget") && r.querySelector(".connect").hidden === false'))
  await evaluate('sessionStorage.setItem("fixture-remembered", "revoked")')
  await send('Page.reload')
  await until(() => evaluate('r?.querySelector(".error").textContent.includes("Connect with a passkey or authenticator")'))
  assert.equal(await evaluate('r.querySelector(".connect").hidden'), false)
  assert.equal(await evaluate('r.querySelector("#message-list").hidden'), true)
  assert.equal(await evaluate('localStorage.getItem("clevos.inbox.account.v1")'), 'relay-admin')
  await evaluate('r.querySelector("[data-action=passkey]").click()')
  await until(() => evaluate('r.querySelector("#totp-account").value === "relay-admin"'))
  assert.equal(await evaluate('r.querySelector("#totp-code").value'), '')
  assert.equal(await evaluate('r.querySelector(".connect").hidden'), false)
  console.log('Inbox UI passed (remembering, isolated HTML, remote-content preferences, independent panes and narrow navigation)')
} finally {
  ws?.close()
  chrome.kill()
  if (chrome.exitCode === null && chrome.signalCode === null) await once(chrome, 'exit')
  server.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 3 })
}
