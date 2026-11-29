'use strict'
// The Discord session: renewed on refresh, kept through trouble, signed out only for a reason that is logged, and shown from the session itself.
const test = require('node:test')
const assert = require('node:assert')
const crypto = require('node:crypto')
const { EventEmitter } = require('node:events')
const fs = require('fs')
const os = require('os')
const path = require('path')
const { createAuth } = require('../lib/auth')

const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519')
const pub = publicKey.export({ type: 'spki', format: 'der' }).toString('base64')
const ID = '80351110224678912'
const DAY = 86400000
function entitlement() {
  const now = Date.now()
  const p = Buffer.from(JSON.stringify({ sub: ID, premium: true, iat: now, exp: now + DAY })).toString('base64url')
  return `${p}.${crypto.sign(null, Buffer.from(p), privateKey).toString('base64url')}`
}
const token = n => `v2.${ID}.${n}.sig`
const safeStorage = { isEncryptionAvailable: () => true, encryptString: t => Buffer.from('E' + t), decryptString: b => { const s = b.toString(); if (s[0] !== 'E') throw new Error('bad'); return s.slice(1) } }

function setup({ dir = fs.mkdtempSync(path.join(os.tmpdir(), 'au-')), storage = safeStorage, saved } = {}) {
  const file = path.join(dir, 'auth.json')
  if (saved) fs.writeFileSync(file, JSON.stringify({ v: 1, enc: storage.encryptString(JSON.stringify(saved)).toString('base64') }))
  const answers = [], log = []
  const transport = { request: (opts, cb) => {
    const req = new EventEmitter()
    req.write = () => {}
    req.end = () => {
      const a = answers.shift()
      Promise.resolve(a && a.wait).then(() => {
        if (!a) return req.emit('error', new Error('offline'))
        const res = new EventEmitter(); res.statusCode = a.status; cb(res); res.emit('data', JSON.stringify(a.json)); res.emit('end')
      })
    }
    return req
  } }
  const auth = createAuth({ BOT_URL: 'https://bot.test', userDataDir: dir, safeStorage: storage, publicKey: pub, log: m => log.push(m), transport })
  const stored = () => JSON.parse(storage.decryptString(Buffer.from(JSON.parse(fs.readFileSync(file, 'utf8')).enc, 'base64')))
  return { auth, dir, file, answers, log, stored }
}
const saved = (age = 0) => ({ session: token(1), entitlement: entitlement(), discordUserId: ID, sessionAt: Date.now() - age, profile: { name: 'Jopa', avatar: null } })
const ok = session => ({ status: 200, json: { ok: true, entitlement: entitlement(), session } })

test('the linked account comes from the stored session, so it survives a restart', async () => {
  const t = setup({ saved: saved() })
  await t.auth.ready
  assert.deepStrictEqual(t.auth.account(), { linked: true, discordUserId: ID, profile: { name: 'Jopa', avatar: null } })
  assert.strictEqual(t.auth.loadState(), 'ok')
  t.auth.logout()
  assert.deepStrictEqual(t.auth.account(), { linked: false, discordUserId: null, profile: null })
  assert.ok(t.log.includes('signed out: logout'))
})

test('a renewed session replaces the old one and restarts its 30 days', async () => {
  const t = setup({ saved: saved(29 * DAY) })
  await t.auth.ready
  t.answers.push(ok(token(2)))
  assert.strictEqual((await t.auth.refresh()).ok, true)
  await t.auth.flushed()
  assert.strictEqual(t.stored().session, token(2))
  assert.ok(Date.now() - t.stored().sessionAt < 60000)
})

test('an older bot sends no session, and another account\'s token is ignored', async () => {
  for (const session of [undefined, 'v2.99999999999.1.sig', 42]) {
    const t = setup({ saved: saved(5 * DAY) })
    await t.auth.ready
    t.answers.push(ok(session))
    assert.strictEqual((await t.auth.refresh()).ok, true)
    await t.auth.flushed()
    assert.strictEqual(t.stored().session, token(1))
    assert.ok(Date.now() - t.stored().sessionAt > 4 * DAY)
  }
})

test('a server problem keeps the session; a refusal signs out and says why', async () => {
  const t = setup({ saved: saved() })
  await t.auth.ready
  t.answers.push({ status: 503, json: { ok: false, reason: 'unavailable' } })
  assert.deepStrictEqual(await t.auth.refresh(), { ok: true, reason: 'offline', isPremium: true })
  assert.strictEqual((await t.auth.refresh()).reason, 'offline')   // no connection at all
  assert.ok(t.auth.hasSession())
  t.answers.push({ status: 403, json: { ok: false, reason: 'not_in_server' } })
  assert.deepStrictEqual(await t.auth.refresh(), { ok: false, reason: 'not_in_server' })
  assert.ok(!t.auth.hasSession())
  assert.ok(t.log.includes('signed out: not_in_server'))
  assert.ok(!t.log.join(' ').includes('v2.'), 'no token in the log')
})

test('an answer that arrives after sign-out does not bring the session back', async () => {
  const t = setup({ saved: saved() })
  await t.auth.ready
  let release
  t.answers.push({ ...ok(token(3)), wait: new Promise(r => { release = r }) })
  const pending = t.auth.refresh()
  await new Promise(r => setImmediate(r))
  t.auth.logout()
  release()
  assert.deepStrictEqual(await pending, { ok: false, reason: 'no_token' })
  await t.auth.flushed()
  assert.ok(!t.auth.hasSession())
  assert.ok(!fs.existsSync(t.file))
})

test('why a stored session was not used is recorded, and an unreadable file is kept', async () => {
  const none = setup(); await none.auth.ready
  assert.strictEqual(none.auth.loadState(), 'none')
  const old = setup({ saved: saved(31 * DAY) }); await old.auth.ready
  assert.strictEqual(old.auth.loadState(), 'expired')
  assert.ok(old.log.includes('signed out: expired'))
  const kept = setup({ saved: saved() }); await kept.auth.ready
  const off = setup({ dir: kept.dir, storage: { ...safeStorage, isEncryptionAvailable: () => false } }); await off.auth.ready
  assert.strictEqual(off.auth.loadState(), 'enc_unavailable')
  const broken = setup({ dir: kept.dir, storage: { ...safeStorage, decryptString: () => { throw new Error('bad') } } }); await broken.auth.ready
  assert.strictEqual(broken.auth.loadState(), 'decrypt_failed')
  assert.ok(fs.existsSync(kept.file))
})

test('settings never carry the Discord id, and the Settings page asks main for the account', () => {
  const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8')
  assert.match(read('main.js'), /const PROTECTED_SETTINGS = \[[^\]]*'discordUserId'/)
  assert.ok(!read('js/settings/page.js').includes('settings.discordUserId'))
  assert.ok(!read('js/settings/views.js').includes('settings.discordUserId'))
  assert.ok(!read('js/gate/view.js').includes('settings.discordUserId'))
  assert.ok(read('js/settings/page.js').includes('api.authAccount()'))
})
