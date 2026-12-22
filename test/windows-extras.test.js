const test = require('node:test')
const assert = require('node:assert')
const facts = require('../lib/windows/facts')
const changes = require('../lib/windows/changes')
const quiet = require('../lib/windows/quiet')
const setup = require('../lib/windows/setup-file')
const live = require('../lib/windows/live')
const detect = require('../lib/windows/detect')
const Windows = require('../lib/windows')

const NOW = Date.parse('2026-12-22T12:00:00Z')
const WRITES = /\b(Set|New|Remove|Disable|Enable|Stop|Restart)-(ItemProperty|Item|Service|ScheduledTask|Content|AppxPackage)\b|sc\.exe|bcdedit|reg add/i

test('facts: read only, build string, support date only for Home and Pro, unreadable values left out', () => {
  assert.doesNotMatch(facts.script(), WRITES)
  const raw = facts.parse('JJFACT:' + JSON.stringify({ version: '26H2', build: '26300', ubr: '9711', edition: 'Core', updateAt: '2026-10-24', restartPending: false }))
  const d = facts.describe(raw, { bootAt: 5, now: NOW })
  assert.deepStrictEqual([d.name, d.version, d.build, d.supportEnd, d.supportOver, d.updateAt, d.restartPending], ['Windows 11', '26H2', '26300.9711', '2028-10-09', false, '2026-10-24', false])
  assert.strictEqual(facts.describe({ ...raw, edition: 'Enterprise' }, { now: NOW }).supportEnd, null)
  assert.strictEqual(facts.describe({ ...raw, version: '24H2' }, { now: NOW }).supportOver, true)
  assert.strictEqual(facts.describe({}, { now: NOW }).build, null)
  assert.strictEqual(facts.describe(null), null)
})

test('changes: only what flipped, never what Jylli changed, and a switch that goes back drops out', () => {
  const at = (when, build, states) => ({ when, build, states })
  const a = at(1, '1.1', { x: 'set', y: 'set', z: 'unset' })
  const b = at(2, '1.2', { x: 'unset', y: 'unset', z: 'unset', w: 'set' })
  const log = changes.update([], a, b, new Set(['y']))
  assert.deepStrictEqual(log, [{ id: 'x', from: 'set', to: 'unset', at: 2, buildFrom: '1.1', buildTo: '1.2' }])
  assert.deepStrictEqual(changes.update(log, b, at(3, '1.2', { x: 'set' })), [], 'back where it was')
  assert.deepStrictEqual(changes.update([], null, b), [], 'the first reading has nothing to compare with')
  assert.deepStrictEqual(changes.snapshot({ a: { state: 'all' }, b: { state: 'some' }, c: { state: 'unread' }, d: { state: 'na' } }), { a: 'set', b: 'unset' })
})

test('quiet: read only, parses samples, claims a difference only when the ranges do not overlap', () => {
  assert.doesNotMatch(quiet.script([1, 2]), WRITES)
  assert.match(quiet.script([1, 2]), /\$own = @\(1,2\) \+ \$PID/)
  const run = s => quiet.parse('JJQUIET:' + JSON.stringify({ samples: s, processes: 200, top: [{ name: 'svchost', cpu: 1.24 }] }))
  const busy = run([5, 6, 5, 7, 6, 5, 6, 30, 5, 6]), calm = run([2, 2, 3, 2, 2, 1, 2, 3, 2, 2])
  assert.deepStrictEqual([busy.median, busy.lo, busy.hi], [6, 5, 7])
  assert.strictEqual(quiet.compare(busy, calm), 'lower')
  assert.strictEqual(quiet.compare(calm, busy), 'higher')
  assert.strictEqual(quiet.compare(busy, run([4, 5, 6, 5, 6, 5, 7, 6, 5, 4])), 'same')
  assert.strictEqual(quiet.compare(null, calm), null)
  assert.strictEqual(run([1, 2]), null, 'too few samples say nothing')
  assert.strictEqual(quiet.parse('garbage'), null)
})

const row = (id, status, more) => ({ id, status, tier: 1, retired: false, caution: null, ...more })

test('setup file: exports what is set, and loading only offers what differs', () => {
  const model = { items: [row('game-dvr', 'on'), row('game-mode-on', 'native'), row('disable-fso', 'off'), row('biometrics-off', 'off', { tier: 3 }), row('win-tips', 'off', { caution: 'x' })] }
  const doc = setup.build(model, { app: '1', now: NOW })
  assert.deepStrictEqual(doc.set, ['game-dvr', 'game-mode-on'])
  const p = setup.parse(JSON.stringify({ ...doc, set: ['game-dvr', 'disable-fso', 'biometrics-off', 'win-tips', 'recall-off', 'nope', 7] }))
  const plan = setup.plan(model, p.ids)
  assert.deepStrictEqual(plan.apply, ['disable-fso'])
  assert.strictEqual(plan.already, 1)
  assert.deepStrictEqual(plan.skipped.map(s => s.why), ['expert', 'caution', 'not-here', 'unknown'])
  for (const [text, reason] of [['{', 'not-a-setup'], ['{"kind":"x","set":[]}', 'not-a-setup'], [JSON.stringify({ kind: setup.KIND, v: 2, set: [] }), 'newer'], ['x'.repeat(setup.MAX_BYTES + 1), 'too-large']]) {
    assert.deepStrictEqual(setup.parse(text), { ok: false, reason })
  }
})

test('service: facts and outside changes come with a scan; the background check is refused under a game', async () => {
  const reg = {}
  for (const r of detect.requests(detect.plan())) reg[r.k] = r.a === 's' || r.a === 't' ? 'Automatic' : r.a === 'f' ? 'True' : r.a === 'x' ? 'True' : null
  const DVR = ['r|HKCU:\\System\\GameConfigStore|GameDVR_Enabled', 'r|HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\GameDVR|AppCaptureEnabled']
  let store = null, t = 100, ubr = '1', game = true, journal = []
  const svc = Windows.create({
    runPS: async () => ({ ok: true, out: 'JJWIN:' + JSON.stringify(reg) + '\nJJFACT:' + JSON.stringify({ version: '26H2', build: '26300', ubr, edition: 'Core' }) }),
    applyBatch: async () => ({}), journalList: () => journal, undo: async () => ({}), tweakMeta: () => [], applicability: () => ({}), settings: () => ({}),
    state: { read: () => store, write: v => { store = JSON.parse(JSON.stringify(v)) } }, now: () => t++, bootMs: () => 1, gameRunning: () => game,
  })
  for (const k of DVR) reg[k] = '0'
  let r = await svc.scan()
  assert.deepStrictEqual(r.changes, [])
  assert.strictEqual(r.facts.build, '26300.1')
  for (const k of DVR) reg[k] = '1'
  ubr = '2'
  r = await svc.scan()
  assert.deepStrictEqual(r.changes.map(c => [c.id, c.to, c.buildFrom, c.buildTo]), [['game-dvr', 'unset', '26300.1', '26300.2']])
  svc.dismissChanges()
  assert.deepStrictEqual((await svc.scan()).changes, [])
  journal = [{ tweakId: 'game-dvr', ts: t + 50 }]
  for (const k of DVR) reg[k] = '0'
  assert.deepStrictEqual((await svc.scan()).changes, [], 'a change the journal knows is ours')
  assert.deepStrictEqual(await svc.quiet(), { ok: false, error: 'game-running' })
})

test('live: sync writes nothing to the registry, apply records through Set-ItemProperty', () => {
  assert.doesNotMatch(live.sync(), WRITES)
  assert.match(live.sync(), /ImmersiveColorSet/)
  assert.match(live.animationsOff(), /Set-ItemProperty -Path \$d -Name UserPreferencesMask/)
})

test('the probe fits on a PowerShell command line (main.js passes it as -Command)', () => {
  const s = require('../lib/windows/detect').buildScript() + require('../lib/windows/facts').script()
  assert.ok(s.length + (s.match(/["\\]/g) || []).length < 28000, 'probe is ' + s.length + ' characters')
})

test('a switch this edition does not have is left out even before the hardware scan is ready', async () => {
  const Windows = require('../lib/windows'), facts = require('../lib/windows/facts')
  const ids = async edition => {
    const svc = Windows.create({ runPS: async () => ({ ok: true, out: 'JJWIN:{}\n' + facts.MARK + JSON.stringify({ build: '26200', edition }) }), applyBatch: async () => ({}), journalList: () => [], undo: async () => ({}), tweakMeta: () => [], applicability: () => ({}), settings: () => ({}), state: { read: () => null, write: () => {} } })
    return (await svc.scan()).model.items.map(i => i.id)
  }
  assert.ok(!(await ids('Core')).includes('widgets-off'))
  assert.ok((await ids('Professional')).includes('widgets-off'))
})
