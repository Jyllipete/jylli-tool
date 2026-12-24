'use strict'
// Sign-in finishes on this computer: a real listener on 127.0.0.1, a stand-in bot.
const test = require('node:test')
const assert = require('node:assert')
const crypto = require('node:crypto')
const http = require('node:http')
const { EventEmitter } = require('node:events')
const fs = require('fs')
const os = require('os')
const path = require('path')
const { createAuth } = require('../lib/auth')
const { openLoopback } = require('../lib/signin-loopback')

const BOT = 'https://bot.test'
const CLAIM = 'a'.repeat(48), PAGE = 'b'.repeat(48), STATE = 'c'.repeat(48)
const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519')
const pub = publicKey.export({ type: 'spki', format: 'der' }).toString('base64')
const ID = '80351110224678912'
function entitlement() {
  const now = Date.now()
  const p = Buffer.from(JSON.stringify({ sub: ID, premium: true, booster: true, iat: now, exp: now + 86400000 })).toString('base64url')
  return `${p}.${crypto.sign(null, Buffer.from(p), privateKey).toString('base64url')}`
}

const visit = (port, query, { host = `127.0.0.1:${port}`, method = 'GET' } = {}) => new Promise((resolve, reject) => {
  http.request({ host: '127.0.0.1', port, method, path: query, headers: { host }, agent: false }, res => { res.resume(); res.on('end', () => resolve(res)) }).on('error', reject).end()
})
const doneQuery = `/done?claim=${CLAIM}&page=${PAGE}`

test('the listener accepts one well formed visit, sends the browser on and closes', async () => {
  const l = await openLoopback({ botUrl: BOT, timeoutMs: 5000 })
  assert.strictEqual(l.challenge, crypto.createHash('sha256').update(l.verifier).digest('hex'))
  for (const [q, opts] of [['/', {}], ['/done', {}], [`/done?claim=short&page=${PAGE}`, {}], [`/other?claim=${CLAIM}&page=${PAGE}`, {}],
    [doneQuery, { host: 'evil.example' }], [doneQuery, { method: 'POST' }]]) assert.strictEqual((await visit(l.port, q, opts)).statusCode, 404, q)
  assert.strictEqual(l.claim(), null)
  const res = await visit(l.port, doneQuery)
  assert.strictEqual(res.statusCode, 302)
  assert.strictEqual(res.headers.location, `${BOT}/v2/auth/done?page=${PAGE}`)
  assert.strictEqual(l.claim(), CLAIM)
  await new Promise(r => setTimeout(r, 30))
  assert.ok(l.closed())
  await assert.rejects(visit(l.port, doneQuery))
})

test('the listener closes by itself when nobody comes', async () => {
  const l = await openLoopback({ botUrl: BOT, timeoutMs: 20 })
  await new Promise(r => setTimeout(r, 60))
  assert.ok(l.closed())
})

function setup(opts = {}) {
  const sent = [], listeners = []
  const bot = { start: () => ({ status: 200, json: { state: STATE, url: 'https://discord.com/x', loopback: true } }), get: { status: 'pending' },
    post: () => ({ status: 'ok', session: `v2.${ID}.1.sig`, entitlement: entitlement(), discordUserId: ID, profile: { name: 'Jopa' } }) }
  const transport = { request: (o, cb) => {
    const req = new EventEmitter()
    let body = ''
    req.write = d => { body += d }
    req.end = () => setImmediate(() => {
      sent.push({ method: o.method, path: o.path, body: body ? JSON.parse(body) : null })
      const a = o.path === '/v2/auth/start' ? bot.start() : { status: 200, json: o.method === 'POST' ? bot.post() : bot.get }
      const res = new EventEmitter(); res.statusCode = a.status; cb(res); res.emit('data', JSON.stringify(a.json)); res.emit('end')
    })
    return req
  } }
  const listen = async args => { const l = await openLoopback(args); listeners.push(l); return l }
  const auth = createAuth({ BOT_URL: BOT, userDataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'si-')), publicKey: pub, transport, listen, ...opts })
  return { auth, sent, listeners, bot }
}

test('the session is asked for only after the browser came back, with the claim and the verifier', async () => {
  const t = setup()
  assert.strictEqual((await t.auth.start({ lang: 'fi' })).state, STATE)
  const l = t.listeners[0]
  assert.deepStrictEqual(t.sent[0].body, { lang: 'fi', port: l.port, challenge: l.challenge })
  assert.strictEqual((await t.auth.poll(STATE)).status, 'pending')
  assert.strictEqual(t.sent[1].method, 'GET')
  await visit(l.port, doneQuery)
  assert.strictEqual((await t.auth.poll(STATE)).status, 'ok')
  assert.deepStrictEqual(t.sent[2].body, { state: STATE, claim: CLAIM, verifier: l.verifier })
  assert.ok(t.auth.hasSession())
})

test('a session handed out on the plain poll is not taken', async () => {
  const t = setup()
  await t.auth.start()
  t.bot.get = t.bot.post()
  assert.strictEqual((await t.auth.poll(STATE)).status, 'pending')
  assert.ok(!t.auth.hasSession())
  t.auth.cancelSignIn()
})

test('refusal, cancel, a new attempt and logout all close the listener', async () => {
  const t = setup()
  await t.auth.start()
  t.bot.get = { status: 'denied', reason: 'banned' }
  assert.deepStrictEqual(await t.auth.poll(STATE), { status: 'denied', reason: 'banned' })
  assert.ok(t.listeners[0].closed())
  await t.auth.start(); await t.auth.start()
  assert.ok(t.listeners[1].closed() && !t.listeners[2].closed())
  t.auth.cancelSignIn()
  assert.ok(t.listeners[2].closed())
  assert.strictEqual((await t.auth.poll(STATE)).status, 'expired')
  await t.auth.start(); t.auth.logout()
  assert.ok(t.listeners[3].closed())
})

test('no sign-in without the listener or with a bot that does not know the new flow', async () => {
  const t = setup()
  t.bot.start = () => ({ status: 200, json: { state: STATE, url: 'https://discord.com/x' } })
  assert.deepStrictEqual(await t.auth.start(), { failed: 'server' })
  assert.ok(t.listeners[0].closed())
  const broken = setup({ listen: async () => { throw new Error('EACCES') } })
  assert.deepStrictEqual(await broken.auth.start(), { failed: 'blocked' })
  assert.strictEqual(broken.sent.length, 0)
})

test('a start that fails says why', async () => {
  const t = setup()
  t.bot.start = () => ({ status: 429, json: { error: 'rate_limited' } })
  assert.deepStrictEqual(await t.auth.start(), { failed: 'rate' })
  t.bot.start = () => ({ status: 500, json: {} })
  assert.deepStrictEqual(await t.auth.start(), { failed: 'server' })
  const down = setup({ transport: { request: () => { const r = new EventEmitter(); r.write = () => {}; r.end = () => setImmediate(() => r.emit('error', Object.assign(new Error('x'), { code: 'ENOTFOUND' }))); return r } } })
  assert.deepStrictEqual(await down.auth.start(), { failed: 'offline' })
  assert.ok(down.listeners[0].closed())
})

test('the browser coming back is reported at once, and only once', async () => {
  const t = setup(), seen = []
  await t.auth.start({ onApproved: s => seen.push(s) })
  const l = t.listeners[0]
  await visit(l.port, doneQuery)
  await visit(l.port, doneQuery).catch(() => {})
  assert.deepStrictEqual(seen, [STATE])
})
