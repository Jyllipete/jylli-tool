const test = require('node:test')
const assert = require('node:assert')
const P = require('../js/home/pure')

const NOW = Date.UTC(2026, 10, 12, 12)

test('score line: steps between readings, change marks on their day, nothing drawn without a reading', () => {
  const D = 86400000
  assert.strictEqual(P.scoreLine([], [], NOW, 100, 50), null)
  const l = P.scoreLine([{ ts: NOW - 28 * D, score: 60 }, { ts: NOW - 14 * D, score: 80 }], [{ ts: NOW - 14 * D, n: 3 }], NOW, 100, 50)
  assert.deepStrictEqual(l.points.map(p => [p.x, p.score, p.changes]), [[0, 60, 0], [50, 80, 3]])
  assert.match(l.path, /^M 0 [\d.]+ H 50 V [\d.]+ H 100$/)
  assert.deepStrictEqual(l.marks, [{ x: 50, ts: NOW - 14 * D, n: 3 }])
  assert.ok(l.lo <= 60 && l.hi >= 80 && l.lo >= 0 && l.hi <= 100)
  const one = P.scoreLine([{ ts: NOW, score: 100 }], null, NOW, 100, 50)
  assert.ok(one.hi - one.lo >= 20, 'a single reading is not blown up to the whole box')
  assert.deepStrictEqual(P.duration(130), { h: 2, m: 10 })
  assert.strictEqual(P.duration(null), null)
})

test('bytes: binary units, one decimal under 10', () => {
  assert.deepStrictEqual(P.bytes(0), { n: '0', u: 'B' })
  assert.deepStrictEqual(P.bytes(1536), { n: '1.5', u: 'KB' })
  assert.deepStrictEqual(P.bytes(2.4 * 1073741824), { n: '2.4', u: 'GB' })
  assert.deepStrictEqual(P.bytes(15.7 * 1048576), { n: '16', u: 'MB' })
  assert.deepStrictEqual(P.bytes(400 * 1048576), { n: '400', u: 'MB' })
  assert.strictEqual(P.bytes(-1), null)
  assert.strictEqual(P.bytes(NaN), null)
})

test('seconds and ago', () => {
  assert.strictEqual(P.seconds(-9200), '9.2')
  assert.strictEqual(P.seconds(null), null)
  assert.deepStrictEqual(P.ago(NOW - 30e3, NOW), { key: 'agoNow', n: 0 })
  assert.deepStrictEqual(P.ago(NOW - 10 * 60e3, NOW), { key: 'agoMin', n: 10 })
  assert.deepStrictEqual(P.ago(NOW - 5 * 3600e3, NOW), { key: 'agoHour', n: 5 })
  assert.deepStrictEqual(P.ago(NOW - 3 * 86400e3, NOW), { key: 'agoDay', n: 3 })
  assert.strictEqual(P.ago(undefined, NOW), null)
  assert.deepStrictEqual(P.ago(NOW + 5000, NOW), { key: 'agoNow', n: 0 })
})

test('move copy: home moves live in home2, concierge moves keep their group', () => {
  assert.deepStrictEqual(P.moveCopy({ kind: 'home', titleKey: 'protectTitle', whyKey: 'protectWhy' }), { group: 'home2', titleKey: 'm_protectTitle', whyKey: 'm_protectWhy' })
  assert.strictEqual(P.moveCopy({ kind: 'concierge', titleKey: 'essentialsTitle', whyKey: 'essentialsWhy' }).group, 'concierge')
  assert.strictEqual(P.moveCopy(null), null)
})

test('move vars: raw byte counts become a size text', () => {
  assert.strictEqual(P.moveVars({ vars: { bytes: 3 * 1073741824 } }).size, '3.0 GB'.replace('3.0', '3.0'))
  assert.strictEqual(P.moveVars({ vars: { n: 4 } }).n, 4)
  assert.deepStrictEqual(P.moveVars({}), {})
})

test('tone boundaries match the index', () => {
  assert.deepStrictEqual([P.tone(80), P.tone(79), P.tone(55), P.tone(54), P.tone(null)], ['ok', 'warn', 'warn', 'danger', 'idle'])
})

test('spark: gaps break the line, short series draw nothing', () => {
  assert.strictEqual(P.spark([10], 100, 20), '')
  assert.strictEqual(P.spark([0, 100], 100, 20), 'M 0 20 L 100 0')
  assert.strictEqual(P.spark([0, null, 100, 100], 90, 10), 'M 0 10 M 60 0 L 90 0')
  assert.strictEqual(P.spark([150, -5], 10, 10), 'M 0 0 L 10 10')
})

// ── copy ────────────────────────────────────────────────────────────────────────────
const fs = require('node:fs')
const path = require('node:path')
function loadLang() {
  const L = { en: {}, fi: {} }
  for (const lang of ['en', 'fi']) new Function('LANG', fs.readFileSync(path.join(__dirname, '..', 'js', 'lang', `home-${lang}.js`), 'utf8'))(L)
  return { en: L.en.home2, fi: L.fi.home2 }
}

test('copy: EN and FI have exactly the same keys and the same {placeholders}', () => {
  const { en, fi } = loadLang()
  assert.deepStrictEqual(Object.keys(fi).sort(), Object.keys(en).sort())
  const vars = s => (String(s).match(/\{\w+\}/g) || []).sort().join()
  for (const k of Object.keys(en)) assert.strictEqual(vars(fi[k]), vars(en[k]), 'placeholders differ in ' + k)
})

test('copy: every key the Home code asks for exists', () => {
  const { en } = loadLang()
  const src = fs.readdirSync(path.join(__dirname, '..', 'js', 'home')).filter(f => f.endsWith('.js')).map(f => fs.readFileSync(path.join(__dirname, '..', 'js', 'home', f), 'utf8')).join('\n')
  const used = new Set()
  for (const m of src.matchAll(/\bT\('([A-Za-z0-9_-]+)'/g)) if (!m[1].endsWith('_')) used.add(m[1])   // 'p_' + key style prefixes are covered by the loops below
  for (const k of ['p_', 'pd_', 'sub_']) for (const s of (k === 'sub_' ? ['stability', 'storage', 'memory', 'cpu', 'gpu', 'drivers', 'windows', 'security', 'network', 'config'] : ['health', 'tuned', 'protected'])) used.add(k + s)
  // keys built at run time
  for (const s of ['restore', 'checkup', 'drift', 'cleanup']) { used.add('cu_' + s); used.add('cu_name_' + s) }
  for (const s of ['adds', 'reads', 'undo', 'permanent']) used.add('fx_' + s)
  for (const s of ['waiting', 'running', 'ok', 'partial', 'failed', 'skipped', 'stopped']) used.add('rs_' + s)
  for (const s of ['not_admin', 'protection_off', 'no_restore_point', 'game', 'not_applied', 'busy', 'other']) used.add('rsn_' + s)
  for (const s of ['played', 'playedMany', 'scoreUp', 'scoreDown', 'drift', 'driver', 'windows', 'slower', 'auto', 'restore']) used.add('sn_' + s)
  for (const s of ['cpu', 'gpu', 'ram', 'temp', 'fps']) used.add('v_' + s)
  for (const s of ['game', 'busy', 'nothing', 'run']) used.add('err_' + s)
  for (const s of ['trendUp', 'trendDown', 'trendFlat', 'cuDone', 'cuDoneParts', 'cuStopped', 'cuInterrupted', 'playLaunch', 'playStarting', 'nowMore', 'nowLess']) used.add(s)
  for (const s of ['restore', 'autoOpti', 'tab', 'batch', 'drift', 'admin']) used.add('btn_' + s)
  for (const s of ['fresh', 'stale', 'never', 'unknown']) used.add('rp_' + s)
  for (const s of ['manual', 'stage', 'auto-opti', 'spw', 'ai', 'game-watcher', 'scheduler', 'safety-revert', 'undo']) used.add('via_' + s)
  for (const s of ['agoNow', 'agoMin', 'agoHour', 'agoDay']) used.add(s)
  for (const s of ['verdictNone', 'verdictStrong', 'verdictFair', 'verdictWeak_health', 'verdictWeak_tuned', 'verdictWeak_protected']) used.add(s)
  const Moves = require('../lib/home/moves')
  const ids = new Set(Moves.candidates({ restore: { level: 'never' }, diag: null, drift: { count: 1 }, autoOpti: null, cleanup: { reclaimableBytes: 9e9 }, debloat: { safe: 5 }, isAdmin: false, game: { running: true }, igpuDisplay: { monitor: 'x' }, now: 1 }).map(m => m.id))
  for (const lvl of ['stale']) for (const m of Moves.candidates({ restore: { level: lvl }, diag: { findings: [{ severity: 'high', id: 'x' }] }, autoOpti: { lastAt: 1 }, now: 1e12 })) ids.add(m.id)
  for (const id of ids) if (!id.startsWith('ai-')) { used.add('m_' + id + 'Title'); used.add('m_' + id + 'Why') }
  for (const metric of ['low1', 'avg', 'display']) for (const changed of [['driver'], ['build'], ['gameVersion'], ['res'], ['hz'], ['tweaks'], ['driver', 'build']]) {
    const m = Moves.candidates({ regression: { name: 'x', changed, drops: [{ metric, pct: -8 }] }, autoOpti: { lastAt: 1 }, now: 2 }).find(x => x.id === 'slower')
    used.add('m_' + m.titleKey); used.add('m_' + m.whyKey)
  }
  const Pr = require('../lib/home/processes'), Tr = require('../lib/home/trace')
  for (const id of Pr.IDS) { used.add('pn_' + id); used.add('pr_' + id) }
  for (const id of Tr.TAB_IDS) used.add('trTab_' + id)
  for (const w of Object.keys(Tr.WINDOWS)) used.add('trWin_' + w)
  for (const r of ['needs_driver', 'no_sensor', 'not_supported', 'stale']) used.add('nar_why_' + r)
  for (const k of ['trLoad', 'trTemp', 'trPower', 'trVram', 'trClock', 'trUsed', 'trTotal', 'trRead', 'trWrite', 'trRx', 'trTx', 'trActive', 'trDriveTemp']) used.add(k)
  for (const st of [{ unavailable: { reason: 'x' } }, { spike: { ageS: 1, flag: { type: 'process', name: 'a', value: 1 } } }, { spike: { ageS: 1, flag: { type: 'spread' } } }, { spike: { ageS: 1, flag: { type: 'game' } } },
    { spike: { ageS: 1, flag: { type: 'none' } } }, { spike: { ageS: 1 } }, { now: { secondary: 99 }, ceiling: 95 }, { cmp: { kind: 'high', ratio: 2 } }, { cmp: { kind: 'low' } }, { cmp: { kind: 'normal' } }, {}]) used.add(Tr.narrate(st).key)
  used.add('nar_week')
  const missing = [...used].filter(k => !(k in en))
  assert.deepStrictEqual(missing, [])
})
