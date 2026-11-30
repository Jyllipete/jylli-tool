'use strict'
const test = require('node:test')
const assert = require('node:assert')
const crypto = require('node:crypto')
const { EventEmitter } = require('node:events')
const fs = require('fs')
const os = require('os')
const path = require('path')
const { redact, scrubPaths } = require('../lib/privacy')
const Bundle = require('../lib/support/bundle')
const Activity = require('../lib/support/activity')
const Sheet = require('../js/support/sheet')
const { createAuth } = require('../lib/auth')

const WHO = { userName: 'Matti Meikäläinen', hostName: 'MATTI-PC' }
const SECRETS = ['Matti', 'Meikäläinen', 'MATTI-PC', '192.168.1.37', '10.0.0.2', 'fe80::1c2b:3a4d:5e6f:7a8b', '2001:14ba:1f00:12:3c:9aff:fe12:4b1', 'A4:BB:6D:11:22:33', 'a4-bb-6d-11-22-33',
  'matti@example.fi', '80351110224678912', 'lan.provider.fi', '2A-3B-4C-5D', 'v2.80351110224678912.1760000000000.c2lnbmF0dXJl', 'S-1-5-21-1111111111-2222222222-3333333333-1001', 'HomeNet5G']
const NASTY = [
  'C:\\Users\\Matti Meikäläinen\\Documents\\save.dat opened by matti meikäläinen on matti-pc',
  'adapter 192.168.1.37 gw 10.0.0.2 v6 fe80::1c2b:3a4d:5e6f:7a8b%12 and 2001:14ba:1f00:12:3c:9aff:fe12:4b1',
  'MAC A4:BB:6D:11:22:33 / a4-bb-6d-11-22-33 mail matti@example.fi discord 80351110224678912',
  'Authorization: Bearer v2.80351110224678912.1760000000000.c2lnbmF0dXJl sid S-1-5-21-1111111111-2222222222-3333333333-1001',
  'SSID: HomeNet5G',
  'Connection-specific DNS Suffix  . : lan.provider.fi  DUID 00-01-00-01-2A-3B-4C-5D-A4-BB-6D-11-22-33',
  '    Profile                : HomeNet5G',
]

test('redact removes names, addresses, ids and tokens', () => {
  const out = NASTY.map(l => redact(l, { ...WHO, networkNames: ['HomeNet5G'] })).join('\n')
  for (const s of SECRETS) assert.ok(!out.toLowerCase().includes(s.toLowerCase()), s + ' survived:\n' + out)
  assert.ok(out.includes('C:\\Users\\<user>\\Documents\\save.dat'))
})

test('redact keeps what support needs: versions, public DNS, times, GUIDs, PowerShell and registry text', () => {
  const keep = ['DNS 1.1.1.1 and 8.8.8.8, mask 255.255.255.0', 'Windows 10.0.26200 build 26200', 'driver version 31.0.101.2', 'time 12:34:56 and 2026-11-30T10:00:00.000Z',
    'power 381b4222-f694-41f0-9685-ff5bb260df2e', '[Environment]::ProcessorCount [System.Collections.ArrayList]::new()', 'HKLM\\SYSTEM\\ControlSet001 value 4294967295', 'Jylli Tool 1.6.3']
  for (const l of keep) assert.equal(redact(l, WHO), l)
})

test('redact: a one-letter or empty name replaces nothing, and part of a longer word is left alone', () => {
  assert.equal(redact('a b c', { userName: 'a', hostName: '' }), 'a b c')
  assert.equal(redact('Peterson and Pete', { userName: 'Pete' }), 'Peterson and <user>')
  assert.equal(scrubPaths('D:\\Users\\bob\\x'), 'C:\\Users\\<user>\\x')
})

const input = (over = {}) => ({
  appVersion: '1.6.3', now: Date.parse('2026-11-30T10:00:00Z'), lang: 'fi', who: WHO,
  system: { winVer: 'Windows 11 (Build 26200)', cpu: 'Test CPU', ram: '16 GB', gpu: 'Test GPU', admin: true, isLaptop: false },
  account: { premium: true, signedIn: true },
  diagnostics: { takenAt: Date.parse('2026-11-29T10:00:00Z'), mode: 'quick', score: 71, grades: { storage: 90 }, findings: [{ id: 'disk-low', severity: 'high', path: 'C:\\Users\\Matti Meikäläinen' }] },
  fixRuns: { 'fix-audio': { ts: null, status: 'ok' } }, fixChecks: { 'fix-search': { state: 'needed', why: 'svcOff', vars: { name: 'WSearch' } }, 'fix-nvidia-cp': { state: 'unknown', why: 'launcher' } },
  frozen: [{ name: 'spotify' }],
  journal: [{ ts: 1, action: 'apply', tweakId: 'game-dvr', via: 'manual', changes: [{ kind: 'reg', key: 'HKCU\\Software\\X', name: 'Path', before: { exists: false }, after: { exists: true, value: NASTY[1] } }] }],
  tweakName: () => 'Disable Game DVR', settings: { language: 'fi', gameShieldExclusions: ['C:\\Users\\Matti Meikäläinen\\app.exe'] },
  activity: [...NASTY.map(l => '2026-11-30T09:00:00.000Z info ' + l), '2026-11-30T09:00:01.000Z error it broke'], appLog: ['AUTH signed in 80351110224678912'], ...over,
})

test('the bundle has its sections in order, says what was left out, and carries none of the secrets', () => {
  const b = Bundle.build(input())
  assert.deepEqual(b.sections.map(s => s.id), Bundle.SECTIONS)
  const titles = [...b.text.matchAll(/^== (.+) ==$/gm)].map(m => m[1])
  assert.equal(titles.length, 7); assert.equal(titles[0], 'Jylli Tool support bundle'); assert.equal(titles.at(-1), 'Activity log')
  for (const s of SECRETS) { assert.ok(!b.text.toLowerCase().includes(s.toLowerCase()), s); assert.ok(!b.summary.toLowerCase().includes(s.toLowerCase()), s) }
  for (const want of ['Test CPU', 'Disable Game DVR', 'score 71', '[high] disk-low', 'fix-audio: ok', 'fix-search: needed (svcOff', 'Frozen programs: spotify', 'Plan: Premium', 'it broke', 'Left out on purpose']) assert.ok(b.text.includes(want), want)
  assert.ok(!b.text.includes('fix-nvidia-cp'))
  assert.match(b.summary, /^Jylli Tool 1\.6\.3 · Premium · suomi\n/)
  assert.ok(b.summary.includes('Errors in the activity log: 1') && b.summary.length <= 1200)
})

test('an empty PC still gives a readable bundle', () => {
  const b = Bundle.build({ appVersion: '1.0.0', now: 1000 })
  for (const want of ['Diagnostics: no checkup has been run', 'Fixes run: none', 'Fix checks: not run', 'No changes recorded', 'No activity recorded', 'Signed in with Discord: unknown']) assert.ok(b.text.includes(want), want)
})

test('too long: the oldest lines go and the size stays under the limit the bot accepts', () => {
  const activity = Array.from({ length: 4000 }, (_, i) => `2026-11-30T00:00:00.000Z info line ${i} ` + 'x'.repeat(300))
  const b = Bundle.build(input({ activity }))
  assert.equal(b.trimmed, true)
  assert.ok(b.bytes <= Bundle.MAX_BYTES && Buffer.byteLength(b.text) === b.bytes)
  assert.ok(b.text.includes('line 3999') && !b.text.includes('line 0 '))
  const huge = Bundle.build(input({ system: { cpu: 'y'.repeat(900000) } }))
  assert.ok(huge.bytes <= Bundle.MAX_BYTES)
})

test('what the bot answers is turned into one clear reason', () => {
  assert.deepEqual(Bundle.sendResult({ status: 200, json: { ok: true, channelName: 'tiketti-1' } }), { ok: true, channel: 'tiketti-1' })
  const cases = [[null, 'offline'], [{ status: 404, json: { reason: 'no_ticket' } }, 'no_ticket'], [{ status: 404, json: null }, 'failed'], [{ status: 401 }, 'not_signed_in'], [{ status: 403 }, 'banned'], [{ status: 413, json: null }, 'too_large'], [{ status: 429 }, 'rate_limited'], [{ status: 503 }, 'failed'], [{ status: 200, json: null }, 'failed']]
  for (const [res, reason] of cases) { assert.equal(Bundle.sendResult(res).reason, reason); assert.ok(Sheet.REASONS.includes(reason)) }
  assert.equal(Sheet.resultKey({ ok: false, reason: 'weird' }), 'r_failed')
})

test('every reason and section has copy in both languages', () => {
  const load = l => { global.LANG = { en: {}, fi: {} }; const f = require.resolve('../js/lang/support-' + l + '.js'); delete require.cache[f]; require(f); return global.LANG[l].support2 }
  const en = load('en'), fi = load('fi')
  assert.deepEqual(Object.keys(en).sort(), Object.keys(fi).sort())
  for (const r of Sheet.REASONS) assert.ok(en['r_' + r], r)
  for (const s of Bundle.SECTIONS.filter(x => x !== 'header')) assert.ok(en['sec_' + s], s)
  const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'support', 'sheet.js'), 'utf8')
  for (const m of src.matchAll(/\bT\('([A-Za-z0-9_]+)'(?=[,)])/g)) assert.ok(m[1] in en, m[1])
})

test('activity log: keeps the last lines across a restart, one line per message', () => {
  const files = {}
  const io = { read: f => files[f] || '', write: (f, t) => { files[f] = t }, delay: 60000 }
  const a = Activity.create(io)
  a.add({ msg: 'before the folder is known', level: 'info' })
  a.attach('log'); a.add({ msg: 'two\r\nlines', level: 'warn' }); a.add({ msg: '' }); a.flush()
  const b = Activity.create(io); b.attach('log')
  assert.equal(b.lines().length, 2); assert.match(b.lines()[1], / warn two lines$/)
  for (let i = 0; i < Activity.MAX_LINES + 50; i++) b.add({ msg: 'n' + i })
  assert.equal(b.lines().length, Activity.MAX_LINES); b.flush()
})

test('auth.authorized sends the session as a bearer token and never without one', async () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519')
  const ID = '80351110224678912', now = Date.now()
  const p = Buffer.from(JSON.stringify({ sub: ID, premium: false, iat: now, exp: now + 86400000 })).toString('base64url')
  const entitlement = `${p}.${crypto.sign(null, Buffer.from(p), privateKey).toString('base64url')}`
  const session = `v2.${ID}.1.sig`
  const safeStorage = { isEncryptionAvailable: () => true, encryptString: t => Buffer.from(t), decryptString: b => b.toString() }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-'))
  const seen = []
  const transport = { request: (opts, cb) => {
    const req = new EventEmitter(); let body = ''
    req.write = d => { body += d }
    req.end = () => { seen.push({ opts, body }); const res = new EventEmitter(); res.statusCode = 413; cb(res); res.emit('data', ''); res.emit('end') }
    return req
  } }
  const make = () => createAuth({ BOT_URL: 'https://bot.test', userDataDir: dir, safeStorage, publicKey: publicKey.export({ type: 'spki', format: 'der' }).toString('base64'), log: () => {}, transport })
  const none = make(); await none.ready
  assert.equal((await none.authorized('POST', '/v2/support-bundle', {})).status, 401); assert.equal(seen.length, 0)
  fs.writeFileSync(path.join(dir, 'auth.json'), JSON.stringify({ v: 1, enc: safeStorage.encryptString(JSON.stringify({ session, entitlement, discordUserId: ID, sessionAt: now })).toString('base64') }))
  const a = make(); await a.ready
  const r = await a.authorized('POST', '/v2/support-bundle', { text: 'x' })
  assert.deepEqual(r, { status: 413, json: null })
  assert.equal(seen[0].opts.headers.Authorization, 'Bearer ' + session)
  assert.equal(seen[0].opts.path, '/v2/support-bundle'); assert.deepEqual(JSON.parse(seen[0].body), { text: 'x' })
})
