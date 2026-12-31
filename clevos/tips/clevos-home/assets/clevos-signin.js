/**
 * <clevos-signin> — ClevOS account sign-in against relay-ops /api/auth/*.
 *
 * Methods: passkey (WebAuthn ES256) or IRC DM approval. Accounts with an authenticator app
 * also enter a code after IRC approval; a code alone never signs in.
 * First sign-in is IRC approval (`/msg relay-ops !auth approve CODE` from your SASL
 * account); passkeys and TOTP can only be added from a signed-in session.
 * Session lives in clevosMcpSession (device token + short-lived access tokens).
 */
;(function () {
  'use strict'
  if (typeof customElements === 'undefined' || customElements.get('clevos-signin')) return

  var ACCOUNT_KEY = 'clevos.auth.account'

  function S() {
    return window.clevosMcpSession || null
  }

  // Empty when relay-ops is unavailable here (loopback is only used in OS app mode).
  function base() {
    var s = S()
    return s && s.authBase ? s.authBase() : ''
  }

  function bearer() {
    var s = S()
    return s && s.authorizationHeader ? s.authorizationHeader() : ''
  }

  function api(path, body, method) {
    var headers = { Accept: 'application/json' }
    if (body) headers['Content-Type'] = 'application/json'
    var b = bearer()
    if (b) headers.Authorization = b
    if (!base()) return Promise.reject(new Error('no_auth_base'))
    return fetch(base() + path, {
      method: method || (body ? 'POST' : 'GET'),
      credentials: 'include',
      headers: headers,
      body: body ? JSON.stringify(body) : undefined,
    }).then(function (r) {
      return r
        .json()
        .catch(function () {
          return {}
        })
        .then(function (j) {
          j._status = r.status
          j._ok = r.ok
          return j
        })
    })
  }

  function b64u(buf) {
    var bytes = new Uint8Array(buf)
    var s = ''
    for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i])
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  }

  function unb64u(s) {
    var t = String(s).replace(/-/g, '+').replace(/_/g, '/')
    while (t.length % 4) t += '='
    var bin = atob(t)
    var out = new Uint8Array(bin.length)
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
    return out
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    })
  }

  class ClevosSignin extends HTMLElement {
    connectedCallback() {
      this._pollTimer = null
      this._onTok = () => void this.load()
      window.addEventListener('clevertree-mcp-token', this._onTok)
      this.style.display = 'block'
      void this.load()
    }

    disconnectedCallback() {
      window.removeEventListener('clevertree-mcp-token', this._onTok)
      clearTimeout(this._pollTimer)
    }

    account() {
      var input = this.querySelector('[data-f="account"]')
      var v = (input && input.value) || ''
      v = v.trim().toLowerCase()
      try {
        if (v) localStorage.setItem(ACCOUNT_KEY, v)
      } catch (_) {}
      return v
    }

    savedAccount() {
      try {
        return localStorage.getItem(ACCOUNT_KEY) || ''
      } catch (_) {
        return ''
      }
    }

    msg(text, isErr) {
      var el = this.querySelector('[data-f="msg"]')
      if (el) {
        el.textContent = text || ''
        el.style.color = isErr ? '#dc2828' : ''
      }
    }

    async load() {
      var s = S()
      if (s && s.syncFromSso && !bearer()) {
        try {
          await s.syncFromSso()
        } catch (_) {}
      }
      var me = await api('/api/auth/me').catch(function () {
        return null
      })
      if (!me) return this.renderOffline()
      if (me.authenticated) return this.renderSignedIn(me)
      return this.renderSignedOut()
    }

    renderOffline() {
      var b = base()
      this.innerHTML =
        '<div class="cv-signin cv-muted" style="padding:8px 12px;font-size:13px">' +
        (b
          ? 'Sign-in needs relay-ops running on this computer (' + esc(b) + ').'
          : 'Sign-in is available in the ClevOS desktop app.') +
        '</div>'
    }

    renderSignedIn(me) {
      var grants = (me.grants || []).join(', ')
      var inboxes = (me.inboxes || []).length
      this.innerHTML =
        '<div class="cv-signin" style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:8px 12px;font-size:13px">' +
        '<span>Signed in as <strong>' + esc(me.irc_account) + '</strong></span>' +
        '<span class="cv-muted">' + esc(grants) + (inboxes ? ' · ' + inboxes + ' inbox rule(s)' : '') + '</span>' +
        '<span style="flex:1"></span>' +
        '<button type="button" class="cv-btn" data-a="add-passkey">Add passkey</button>' +
        '<button type="button" class="cv-btn" data-a="totp-enroll">Set up authenticator app</button>' +
        '<button type="button" class="cv-btn cv-btn-ghost" data-a="logout">Sign out</button>' +
        '<div data-f="totp" style="flex-basis:100%"></div>' +
        '<div data-f="msg" class="cv-muted" style="flex-basis:100%"></div></div>'
      this.querySelector('[data-a="add-passkey"]').onclick = () => void this.addPasskey()
      this.querySelector('[data-a="totp-enroll"]').onclick = () => void this.enrollTotp()
      this.querySelector('[data-a="logout"]').onclick = () => {
        var s = S()
        void Promise.resolve(s && s.logout ? s.logout() : null).then(() => this.load())
      }
    }

    renderSignedOut() {
      var acct = this.savedAccount()
      this.innerHTML =
        '<div class="cv-signin" style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:8px 12px;font-size:13px">' +
        '<strong>Sign in</strong>' +
        '<input data-f="account" placeholder="IRC account" autocomplete="username webauthn" value="' + esc(acct) + '" ' +
        'style="width:10rem" class="cv-input" />' +
        '<button type="button" class="cv-btn" data-a="passkey">Passkey</button>' +
        '<button type="button" class="cv-btn" data-a="irc">Approve via IRC</button>' +
        '<div data-f="step" style="flex-basis:100%"></div>' +
        '<div data-f="msg" class="cv-muted" style="flex-basis:100%"></div></div>'
      this.querySelector('[data-a="passkey"]').onclick = () => void this.passkeyLogin()
      this.querySelector('[data-a="irc"]').onclick = () => void this.ircLogin()
    }

    async finishLogin(j) {
      if (!j || !j.access_token) {
        this.msg((j && (j.hint || j.error)) || 'Sign-in failed', true)
        return
      }
      clearTimeout(this._pollTimer)
      var s = S()
      if (s && s.rememberDevice) await s.rememberDevice(j)
      await this.load()
    }

    async ircLogin() {
      var acct = this.account()
      if (!acct) return this.msg('Enter your IRC account first', true)
      var j = await api('/api/auth/irc-challenge/start', { irc_account: acct })
      if (!j.code) return this.msg(j.error || 'Could not start IRC approval', true)
      this.msg('From IRC signed in as ' + acct + ', send:  /msg relay-ops !auth approve ' + j.code + '   (waiting…)')
      var deadline = Date.now() + 5 * 60 * 1000
      var poll = async () => {
        if (!this.isConnected) return
        if (Date.now() > deadline) return this.msg('IRC approval timed out — try again', true)
        var r = await api('/api/auth/irc-challenge/poll', { code: j.code }).catch(function () {
          return {}
        })
        if (r.access_token) return this.finishLogin(r)
        if (r.code_required) return this.askLoginCode(r.step_token)
        this._pollTimer = setTimeout(poll, 2000)
      }
      this._pollTimer = setTimeout(poll, 2000)
    }

    /** Show a code field in `where` and pass the entered code to `submit`. */
    askCode(where, label, submit) {
      var box = this.querySelector('[data-f="' + where + '"]')
      if (!box) return
      box.innerHTML =
        '<form style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:6px"><label>' + esc(label) +
        ' <input name="code" autocomplete="one-time-code" required class="cv-input" style="width:9rem" /></label>' +
        '<button type="submit" class="cv-btn">Continue</button></form>'
      var form = box.querySelector('form')
      form.code.focus()
      form.onsubmit = (e) => {
        e.preventDefault()
        void submit(form.code.value.trim())
      }
    }

    askLoginCode(stepToken) {
      this.msg('IRC approved. Now enter a code from your authenticator app.')
      this.askCode('step', 'Authenticator or recovery code', async (code) => {
        await this.finishLogin(await api('/api/auth/totp/verify', { step_token: stepToken, code: code }))
      })
    }

    /** Changing how you sign in needs the current code, unless you just used a passkey. */
    async withFreshCheck(path, next) {
      var j = await api(path, {})
      if (j.error !== 'fresh_check_required') return next(j)
      this.msg(j.hint)
      this.askCode('totp', 'Current authenticator or recovery code', async (code) => {
        var again = await api(path, { code: code })
        if (again.error) return this.msg(again.hint || again.error, true)
        this.querySelector('[data-f="totp"]').innerHTML = ''
        this.msg('')
        await next(again)
      })
    }

    async passkeyLogin() {
      if (!window.PublicKeyCredential) return this.msg('This browser has no passkey support', true)
      var acct = this.account()
      if (!acct) return this.msg('Enter your IRC account first', true)
      var start = await api('/api/auth/webauthn/login/start', { irc_account: acct })
      if (!start.challenge) return this.msg(start.hint || start.error || 'No passkeys for this account', true)
      try {
        var cred = await navigator.credentials.get({
          publicKey: {
            challenge: unb64u(start.challenge),
            rpId: location.hostname,
            allowCredentials: (start.allow_credentials || []).map(function (id) {
              return { type: 'public-key', id: unb64u(id) }
            }),
            userVerification: 'preferred',
            timeout: 60000,
          },
        })
        var r = cred.response
        await this.finishLogin(
          await api('/api/auth/webauthn/login/finish', {
            challenge: start.challenge,
            credential_id: b64u(cred.rawId),
            client_data_json: b64u(r.clientDataJSON),
            authenticator_data: b64u(r.authenticatorData),
            signature: b64u(r.signature),
          })
        )
      } catch (e) {
        this.msg('Passkey sign-in cancelled or failed: ' + (e && e.message ? e.message : e), true)
      }
    }

    async addPasskey() {
      if (!window.PublicKeyCredential) return this.msg('This browser has no passkey support', true)
      await this.withFreshCheck('/api/auth/webauthn/register/start', (start) => this.createPasskey(start))
    }

    async createPasskey(start) {
      if (!start.challenge) return this.msg(start.error || 'Could not start passkey setup', true)
      try {
        var cred = await navigator.credentials.create({
          publicKey: {
            challenge: unb64u(start.challenge),
            rp: { name: 'ClevOS', id: location.hostname },
            user: {
              id: new TextEncoder().encode(start.irc_account),
              name: start.irc_account,
              displayName: start.irc_account,
            },
            pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
            excludeCredentials: (start.exclude_credentials || []).map(function (id) {
              return { type: 'public-key', id: unb64u(id) }
            }),
            authenticatorSelection: { residentKey: 'preferred', userVerification: 'preferred' },
            attestation: 'none',
            timeout: 60000,
          },
        })
        var r = cred.response
        if (typeof r.getPublicKey !== 'function' || r.getPublicKeyAlgorithm() !== -7) {
          return this.msg('This authenticator did not offer an ES256 key', true)
        }
        var j = await api('/api/auth/webauthn/register/finish', {
          challenge: start.challenge,
          credential_id: b64u(cred.rawId),
          public_key_b64: b64u(r.getPublicKey()),
          alg: -7,
          client_data_json: b64u(r.clientDataJSON),
          transports: typeof r.getTransports === 'function' ? r.getTransports() : [],
          label: navigator.platform || 'passkey',
        })
        this.msg(j.ok ? 'Passkey added for ' + location.hostname + '. Next time choose “Passkey”.' : j.error || 'Failed', !j.ok)
      } catch (e) {
        this.msg('Passkey setup cancelled or failed: ' + (e && e.message ? e.message : e), true)
      }
    }

    async enrollTotp() {
      if (!confirm('Set up a new authenticator app? This replaces any previous one and its recovery codes.')) return
      await this.withFreshCheck('/api/auth/totp/enroll', (j) => this.showTotp(j))
    }

    showTotp(j) {
      var box = this.querySelector('[data-f="totp"]')
      if (!j.ok || !box) return this.msg(j.error || 'Could not enroll', true)
      box.innerHTML =
        '<div style="padding:8px;border:1px solid var(--cv-border,#344658);border-radius:8px;margin-top:6px">' +
        '<div>Add this key to your authenticator app (or open the link on your phone):</div>' +
        '<div><code style="user-select:all">' + esc(j.secret_b32) + '</code></div>' +
        '<div><a href="' + esc(j.otpauth_uri) + '">' + esc(j.otpauth_uri) + '</a></div>' +
        '<div style="margin-top:6px">Recovery codes (each works once — store them safely):</div>' +
        '<div><code style="user-select:all">' + esc((j.recovery_codes || []).join('  ')) + '</code></div></div>'
    }
  }

  customElements.define('clevos-signin', ClevosSignin)
})()
