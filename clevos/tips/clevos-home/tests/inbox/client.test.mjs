import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ENDPOINT, createMailClient, listMessages, messageBody, messagePreview, unwrapMailReply,
} from '../../assets/components/inbox/inbox-client.mjs'

const challengeId = '012345abcdef'
const requestProof = 'x'.repeat(43)
const token = 'fixture-token'
const envelope = (value, isError = false) => ({
  jsonrpc: '2.0',
  id: 1,
  result: { content: [{ type: 'text', text: JSON.stringify(value) }], isError },
})
const sample = { id: '1', subject: 'Fixtures only', from: 'example.test', origin: 'Relay mail', unread: true }

test('web approval requests carry no credentials or redirects, and list uses the resulting bearer', async () => {
  const calls = []
  const call = createMailClient({
    fetch: async (url, request) => {
      assert.equal(url, ENDPOINT)
      assert.equal(request.credentials, 'omit')
      assert.equal(request.redirect, 'error')
      const rpc = JSON.parse(request.body)
      calls.push(rpc.params)
      if (rpc.params.name === 'mcp_auth_begin') {
        assert.equal(request.headers.Authorization, undefined)
        return Response.json(envelope({ ok: true, challenge_id: challengeId }))
      }
      if (rpc.params.name === 'mcp_auth_redeem') {
        assert.equal(request.headers.Authorization, undefined)
        return Response.json(envelope({ ok: true, access_token: token, role: 'inbox_mail_reader' }))
      }
      assert.equal(request.headers.Authorization, 'Bearer ' + token)
      return Response.json(envelope({ ok: true, mail: { messages: [sample] } }))
    },
  })
  await call('passkey_begin')
  const session = await call('redeem', { challenge_id: challengeId, request_proof: requestProof })
  const mail = listMessages(await call('mailbox_list', {}, session.access_token))
  assert.deepEqual(calls, [
    { name: 'mcp_auth_begin', arguments: { approval_method: 'passkey', grants: ['inbox.mail.read', 'inbox.mail.mark_read', 'inbox.mail.mark_unread', 'fleet.manage'], service_id: 'clevertree-inbox', allow_mark_read: true, allow_mark_unread: true } },
    { name: 'mcp_auth_redeem', arguments: { challenge_id: challengeId, request_proof: requestProof } },
    { name: 'inbox_mail_list', arguments: {} },
  ])
  assert.equal(mail[0].source, 'Relay mail')
  assert.equal(mail[0].unread, true)
})

test('desktop passes a typed command with the exact selected message ID', async () => {
  const call = createMailClient({
    invoke: async (command, args) => {
      assert.equal(command, 'inbox_request')
      assert.deepEqual(args, { token, request: { operation: 'mailbox_read', id: sample.id } })
      return { status: 200, body: JSON.stringify(envelope({ ok: true, message: { id: sample.id, body: '<plain text>' } })) }
    },
  })
  const payload = await call('mailbox_read', { id: sample.id }, token)
  assert.equal(messageBody(payload, sample.id), '<plain text>')
  assert.throws(() => messageBody(payload, 'different'), /invalid message/)
  await assert.rejects(call('mark_all_read', {}, token), /Unknown inbox action/)
})

test('MCP tool errors and HTTP auth failures are distinct from empty mail', async () => {
  const denied = envelope({ ok: false, error: 'mailbox_scope_required' }, true)
  assert.throws(() => unwrapMailReply(200, JSON.stringify(denied)), { status: 401 })
  assert.throws(() => unwrapMailReply(403, ''), { status: 403 })
  const pending = envelope({ ok: false, error: 'invalid_status', status: 'awaiting_passkey' }, true)
  assert.throws(() => unwrapMailReply(200, JSON.stringify(pending)), /still waiting/i)
  assert.throws(() => listMessages({ mail: {} }), /invalid message list/)
  assert.throws(() => listMessages({ mail: { messages: [sample, sample] } }), /invalid message identifier/)
  assert.deepEqual(listMessages({ mail: { messages: [] } }), [])
})

test('the stream reply ignores notifications with no matching ID', () => {
  const body = 'data: {"jsonrpc":"2.0","method":"notifications/message"}\r\n\r\n'
    + 'data: ' + JSON.stringify(envelope({ ok: true, message: { id: '1', body: '' } })) + '\r\n\r\n'
  assert.equal(messageBody(unwrapMailReply(200, body), '1'), '')
})

test('passkey pairing uses separate scoped mailbox tools and sends the proof only for redemption', async () => {
  const proof = 'x'.repeat(43)
  const ops = []
  const call = createMailClient({
    invoke: async (command, args) => {
      assert.equal(command, 'inbox_request')
      ops.push(args)
      const result = {
        passkey_begin: { ok: true, challenge_id: challengeId, request_proof: proof },
        passkey_status: { ok: true, status: 'passkey_approved' },
        redeem: { ok: true, access_token: token, role: 'inbox_mail_reader' },
        mailbox_list: { ok: true, messages: [{ ...sample, recipient: 'fixture@example.test' }] },
        mailbox_read: { ok: true, message: { id: sample.id, body: 'Read-only preview' } },
      }[args.request.operation]
      return { status: 200, body: JSON.stringify(envelope(result)) }
    },
  })
  const pending = await call('passkey_begin')
  assert.equal((await call('passkey_status', { challenge_id: pending.challenge_id, request_proof: proof })).status, 'passkey_approved')
  const session = await call('redeem', { challenge_id: pending.challenge_id, request_proof: pending.request_proof })
  const [message] = listMessages(await call('mailbox_list', {}, session.access_token))
  assert.equal(message.source, 'fixture@example.test')
  assert.equal(messageBody(await call('mailbox_read', { id: message.id }, token), message.id), 'Read-only preview')
  assert.deepEqual(ops, [
    { token: '', request: { operation: 'passkey_begin', grants: ['inbox.mail.read', 'inbox.mail.mark_read', 'inbox.mail.mark_unread', 'fleet.manage'] } },
    { token: '', request: { operation: 'passkey_status', challenge_id: challengeId } },
    { token: '', request: { operation: 'redeem', challenge_id: challengeId, request_proof: proof } },
    { token, request: { operation: 'mailbox_list' } },
    { token, request: { operation: 'mailbox_read', id: sample.id } },
  ])
})

test('in-app authenticator approval sends the requester proof and current code', async () => {
  const calls = []
  const call = createMailClient({
    fetch: async (_url, request) => {
      const rpc = JSON.parse(request.body)
      calls.push(rpc.params)
      return Response.json(envelope({ ok: true, challenge_id: challengeId, status: 'passkey_approved' }))
    },
  })
  await call('approve_totp', {
    challenge_id: challengeId, request_proof: requestProof, account: ' relay-admin ', code: ' 123456 ',
  })
  assert.deepEqual(calls, [{
    name: 'mcp_auth_approve_totp',
    arguments: { challenge_id: challengeId, request_proof: requestProof, account: 'relay-admin', code: '123456', grants: ['inbox.mail.read', 'inbox.mail.mark_read', 'inbox.mail.mark_unread', 'fleet.manage'] },
  }])
  await assert.rejects(call('approve_totp', { challenge_id: challengeId, request_proof: requestProof, account: '', code: '123456' }), /Relay account/)
  const denied = envelope({ ok: false, error: 'invalid_totp' }, true)
  assert.throws(() => unwrapMailReply(200, JSON.stringify(denied), 'approve_totp'), /authenticator code was not accepted/)
})

test('renewal and revocation use native IPC without a WebView credential', async () => {
  const calls = []
  const call = createMailClient({
    invoke: async (command, payload) => {
      calls.push({ command, payload })
      return { status: 200, body: JSON.stringify(envelope({ ok: true })) }
    },
  })
  await call('redeem', { challenge_id: challengeId, request_proof: requestProof, remember_mac: true })
  await call('resume', { remember_credential: 'untrusted-input' })
  await call('forget')
  assert.deepEqual(calls.map(({ payload }) => payload), [
    { token: '', request: { operation: 'redeem', challenge_id: challengeId, request_proof: requestProof, remember_mac: true } },
    { token: '', request: { operation: 'resume' } },
    { token: '', request: { operation: 'forget' } },
  ])

  const web = createMailClient({ fetch: async () => assert.fail('Browser must not contact Relay for native operations') })
  await assert.rejects(web('resume'), /requires the Mac app/)
  await assert.rejects(web('forget'), /requires the Mac app/)
  const revoked = envelope({ ok: false, error: 'remembered_mac_unavailable' }, true)
  assert.throws(() => unwrapMailReply(200, JSON.stringify(revoked)), { status: 410 })
})


test('requests optional HTML and a scoped remote resource without sending fetch credentials to a sender', async () => {
  const calls = []
  const call = createMailClient({
    fetch: async (url, request) => {
      assert.equal(url, ENDPOINT)
      assert.equal(request.credentials, 'omit')
      const rpc = JSON.parse(request.body)
      calls.push(rpc.params)
      return Response.json(envelope({ ok: true, message: { id: 'one', body: 'Text', html: '<p>HTML</p>' } }))
    },
  })
  const preview = await call('mailbox_read', { id: 'one', include_html: true }, token)
  assert.deepEqual(messagePreview(preview, 'one'), { text: 'Text', html: '<p>HTML</p>' })
  const url = 'https://media.example.test/image.png'
  await call('mailbox_asset', { id: 'one', url, kind: 'image' }, token)
  assert.deepEqual(calls, [
    { name: 'inbox_mail_preview', arguments: { id: 'one', include_html: true } },
    { name: 'inbox_mail_asset', arguments: { id: 'one', url, kind: 'image' } },
  ])
})

test('Inbox shares Chat Markdown formatting with widgets disabled', async () => {
  const { default: chat } = await import('../../assets/clevertree-room/ct-builtins.js')
  const markdown = '**Bold**\n\n<ct-channel channel="#fixture">'
  assert.match(chat.SiMarkdown.render(markdown), /<ct-channel/)
  const email = chat.SiMarkdown.render(markdown, { widgets: false })
  assert.match(email, /<strong>Bold<\/strong>/)
  assert.doesNotMatch(email, /<ct-channel/)
  assert.match(email, /&lt;ct-channel/)
})
