// Auth/premium state for the main process. No shared secret: Discord OAuth via the bot's v2 API, an opaque
// session token (stored with OS-level encryption through Electron safeStorage) and a signed entitlement.
const fs = require('fs')
const path = require('path')
const https = require('https')
const { verifyEntitlement } = require('./entitlement')
const { openLoopback } = require('./signin-loopback')

const SESSION_MAX_AGE_MS = 30 * 86400000

/** The bot sends { name, avatar }: only a short plain name and a hex avatar hash are kept (the renderer builds a cdn.discordapp.com URL from the hash). */
function cleanProfile(p) {
  if (!p || typeof p !== 'object') return null
  const avatar = typeof p.avatar === 'string' && /^(a_)?[0-9a-f]{1,64}$/.test(p.avatar) ? p.avatar : null
  const name = typeof p.name === 'string' ? p.name.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 32) : ''
  return avatar || name ? { name: name || null, avatar } : null
}

function createAuth({ BOT_URL, userDataDir, safeStorage, userAgent = 'jylli-tool/1.6', publicKey, log = () => {}, transport = https, listen = openLoopback, signInTimeoutMs = 150000 }) {
  const file = path.join(userDataDir, 'auth.json')
  let st = { session: null, entitlement: null, discordUserId: null, sessionAt: 0, profile: null }
  // Why the app is (or is not) signed in, for the log. Never contains a token.
  let _loadState = 'none'
  let _persistFailed = false
  const say = msg => { try { log(msg) } catch { /* logging never breaks auth */ } }
  const noted = state => { _loadState = state; say(state === 'ok' ? 'stored session loaded' : state === 'none' ? 'no stored session' : 'stored session not used: ' + state) }
  const saveFailed = why => { if (!_persistFailed) say('session could not be saved, it will not survive a restart: ' + why); _persistFailed = true }

  // ── persistence (encrypted at rest when the OS supports it; otherwise memory-only) ──
  // Electron's async safeStorage API (the sync one is deprecated); older builds and test fakes fall back to the sync calls.
  const encAvailable = async () => safeStorage ? (typeof safeStorage.isAsyncEncryptionAvailable === 'function' ? !!(await safeStorage.isAsyncEncryptionAvailable()) : !!safeStorage.isEncryptionAvailable()) : false
  const encrypt = async text => typeof safeStorage.encryptStringAsync === 'function' ? safeStorage.encryptStringAsync(text) : safeStorage.encryptString(text)
  const decrypt = async buf => {
    if (typeof safeStorage.decryptStringAsync === 'function') { const r = await safeStorage.decryptStringAsync(buf); return { text: r.result, reEncrypt: !!r.shouldReEncrypt } }
    return { text: safeStorage.decryptString(buf), reEncrypt: false }
  }
  let gen = 0                       // bumped by clear(): a queued write from before it must not bring the file back
  let writeChain = Promise.resolve()
  async function load() {
    let step = 'read_failed'
    try {
      const text0 = fs.readFileSync(file, 'utf8')
      step = 'parse_failed'
      const raw = JSON.parse(text0)
      if (!raw?.enc) return noted('parse_failed')
      step = 'enc_unavailable'
      if (!(await encAvailable())) return noted('enc_unavailable')
      step = 'decrypt_failed'
      const { text, reEncrypt } = await decrypt(Buffer.from(raw.enc, 'base64'))
      step = 'parse_failed'
      const data = JSON.parse(text)
      if (!data || typeof data.session !== 'string') return noted('parse_failed')
      st = { session: data.session, entitlement: data.entitlement || null, discordUserId: data.discordUserId || null, sessionAt: data.sessionAt || 0, profile: cleanProfile(data.profile) }
      if (Date.now() - st.sessionAt > SESSION_MAX_AGE_MS) { noted('expired'); clear('expired') }
      else { noted('ok'); if (reEncrypt) persist() }
    } catch (e) { noted(e && e.code === 'ENOENT' ? 'none' : step) }   // missing or unreadable: signed out (the file is left for the next start)
  }
  function persist() {
    const snapshot = JSON.stringify(st), myGen = gen
    writeChain = writeChain.then(async () => {
      try {
        if (myGen !== gen) return
        if (!(await encAvailable())) return saveFailed('encryption unavailable')
        const enc = (await encrypt(snapshot)).toString('base64')
        if (myGen !== gen) return
        const tmp = file + '.tmp'
        fs.writeFileSync(tmp, JSON.stringify({ v: 1, enc }), 'utf8')
        fs.renameSync(tmp, file)
        _persistFailed = false
      } catch (e) { saveFailed((e && (e.code || e.message)) || 'unknown') }
    })
    return writeChain
  }
  function clear(reason) {
    if (st.session) say('signed out: ' + (/^[a-z_]{1,32}$/.test(reason) ? reason : 'unknown'))
    gen++
    st = { session: null, entitlement: null, discordUserId: null, sessionAt: 0, profile: null }
    try { fs.unlinkSync(file) } catch {}
  }

  // ── http ──
  function request(method, urlPath, { bearer, body, timeoutMs = 7000, anyBody = false } = {}) {
    return new Promise((resolve, reject) => {
      const controller = new AbortController()
      const timer = setTimeout(() => { controller.abort(); reject(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })) }, timeoutMs)
      const url = new URL(BOT_URL + urlPath)
      const payload = body ? JSON.stringify(body) : null
      const req = transport.request({
        hostname: url.hostname, path: url.pathname + url.search, method, signal: controller.signal,
        headers: { 'User-Agent': userAgent, ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}), ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}) },
      }, res => {
        let data = ''
        res.on('data', d => { if (data.length < 64 * 1024) data += d })
        res.on('end', () => {
          clearTimeout(timer)
          try { resolve({ status: res.statusCode, json: JSON.parse(data) }) } catch { if (anyBody) resolve({ status: res.statusCode, json: null }); else reject(Object.assign(new Error('parse fail'), { code: 'EPARSE' })) }
        })
      })
      req.on('error', e => { clearTimeout(timer); reject(e) })
      if (payload) req.write(payload)
      req.end()
    })
  }

  // ── state ──
  /** A request as the signed-in user (the support bundle). -> { status, json }; json is null when the answer had no JSON. The token is never returned or logged. */
  const authorized = async (method, urlPath, body, { timeoutMs = 20000 } = {}) => (hasSession() ? request(method, urlPath, { bearer: st.session, body, timeoutMs, anyBody: true }) : { status: 401, json: { reason: 'no_token' } })
  const entitlement = () => st.session && st.entitlement ? verifyEntitlement(st.entitlement, { publicKey, expectSub: st.discordUserId }) : null
  /** Authoritative premium check used by every gated IPC handler. */
  const isPremium = () => entitlement()?.premium === true
  const hasSession = () => !!st.session && Date.now() - st.sessionAt <= SESSION_MAX_AGE_MS
  const userId = () => st.discordUserId
  const profile = () => st.profile

  function adopt({ session, entitlement: ent, discordUserId }) {
    const p = verifyEntitlement(ent, { publicKey, expectSub: discordUserId })
    if (!p) return false
    st = { session, entitlement: ent, discordUserId, sessionAt: st.session === session ? st.sessionAt : Date.now(), profile: st.profile }
    persist()
    return true
  }

  let signing = null    // the sign-in in progress: { state, back } (back = the listener on this computer)
  let attempt = 0
  function cancelSignIn() { attempt++; if (signing) signing.back.close(); signing = null }

  /**
   * -> the bot's answer { state, url } or { failed }: 'blocked' (no listener on this computer), 'offline', 'rate', 'server' or
   * 'cancelled'. `onApproved(state)` is called the moment the browser comes back, so the screen need not wait for the next poll.
   */
  async function start({ lang, onApproved } = {}) {
    cancelSignIn()
    const mine = attempt
    let back = null
    const onClaim = () => { if (onApproved && signing && signing.back === back) onApproved(signing.state) }
    try { back = await listen({ botUrl: BOT_URL, timeoutMs: signInTimeoutMs, onClaim }) }   // no listener, no sign-in: never the older, weaker way
    catch (e) { say('sign-in not started, cannot listen on this computer: ' + ((e && e.code) || 'unknown')); return { failed: 'blocked' } }
    const fail = failed => { back.close(); return { failed } }
    let answer
    try { answer = await request('POST', '/v2/auth/start', { body: { lang: lang === 'fi' ? 'fi' : 'en', port: back.port, challenge: back.challenge } }) }
    catch (e) { return fail(e && e.code === 'EPARSE' ? 'server' : 'offline') }
    const { status, json } = answer
    if (mine !== attempt) return fail('cancelled')
    if (status === 429) return fail('rate')
    if (status !== 200 || !json.state || !json.url || json.loopback !== true) return fail('server')
    signing = { state: json.state, back }
    return json
  }

  /** Called every couple of seconds while the browser is open. */
  async function poll(state) {
    const current = signing
    if (!current || current.state !== state) return { status: 'expired' }
    const claim = current.back.claim()
    let json
    if (claim) ({ json } = await request('POST', '/v2/auth/poll', { body: { state, claim, verifier: current.back.verifier } }))
    else {
      if (current.back.closed()) { cancelSignIn(); return { status: 'expired' } }
      ;({ json } = await request('GET', `/v2/auth/poll?state=${encodeURIComponent(state)}`))
    }
    if (signing !== current) return { status: 'expired' }   // cancelled or started again while we asked
    if (json.status === 'denied' || json.status === 'expired') { cancelSignIn(); return { status: json.status, reason: json.reason } }
    if (claim && json.status === 'ok') {
      cancelSignIn()
      if (!adopt(json)) return { status: 'denied', reason: 'bad_entitlement' }
      st.profile = cleanProfile(json.profile) || st.profile   // display name + avatar hash for the sign-in screen; an older bot sends none
      persist()
      return { status: 'ok', isPremium: isPremium(), discordUserId: st.discordUserId, profile: st.profile }
    }
    return { status: 'pending' }
  }

  /**
   * Asks the bot for a fresh entitlement. Network trouble is NOT a failure: a valid session keeps the app usable
   * (free tier), and premium continues only while the last signed entitlement is unexpired.
   */
  async function refresh() {
    await ready
    if (!hasSession()) return { ok: false, reason: 'no_token' }
    const sent = st.session, myGen = gen
    try {
      const { status, json } = await request('POST', '/v2/auth/refresh', { bearer: sent })
      // Signed out or signed in again while this was in flight: the answer belongs to the old session and must not undo that.
      if (gen !== myGen || st.session !== sent) return hasSession() ? { ok: true, reason: 'superseded', isPremium: isPremium() } : { ok: false, reason: 'no_token' }
      if (status === 200 && json.ok) {
        // A bot that renews sessions sends a new token: the 30 days then count from the last use, not from the first sign-in.
        const renewed = typeof json.session === 'string' && json.session.length <= 200 && json.session.startsWith('v2.' + st.discordUserId + '.')
        if (!adopt({ session: renewed ? json.session : sent, entitlement: json.entitlement, discordUserId: st.discordUserId })) return { ok: false, reason: 'bad_entitlement' }
        return { ok: true, reason: 'ok', isPremium: isPremium() }
      }
      if (status === 401 || status === 403) { const reason = json.reason || 'invalid_token'; clear(reason); return { ok: false, reason } }
    } catch { /* offline / timeout / 5xx: fall through */ }
    return { ok: true, reason: 'offline', isPremium: isPremium() }
  }

  function logout() { cancelSignIn(); clear('logout') }
  /** What Settings shows about the linked account. No token, nothing from settings.json. */
  const account = () => hasSession() ? { linked: true, discordUserId: st.discordUserId, profile: st.profile } : { linked: false, discordUserId: null, profile: null }

  // Resolves once the stored session has been read; main waits for it before the window opens.
  const ready = load()
  return { start, poll, cancelSignIn, refresh, logout, isPremium, hasSession, userId, profile, account, loadState: () => _loadState, flushed: () => writeChain, request, authorized, ready }
}

module.exports = { createAuth, cleanProfile }
