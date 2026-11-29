const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs'), path = require('path')
const sampler = require('../lib/latency/sampler')
const drivers = require('../lib/latency/drivers')
const F = require('../lib/latency/findings')
const session = require('../lib/latency/session')
const timer = require('../lib/latency/timer')
const driverfile = require('../lib/latency/driverfile')
const { SOURCE } = require('../lib/latency/csharp')

const fixture = n => fs.readFileSync(path.join(__dirname, 'fixtures', 'latency', n), 'utf8')
const PROBE = fixture('probe-desktop.jsonl').split('\n').map(sampler.parseLine).filter(Boolean)

const peak = (count, us, driver, over = 0) => [count, us, driver, 0, over, [count, 0, 0, 0, 0, 0, 0, 0]]
/** A synthetic line: dpc/isr = [us, driver]; spikes = [[us,'d'|'i',driver]] */
function line(t, { dpc = [80, 'ndis.sys'], isr = [10, 'dxgkrnl.sys'], spikes = [], cpu = null, tr, lost = 0, timerCur = 156250 } = {}) {
  const over = k => spikes.filter(s => s[1] === k).length
  return sampler.MARK + JSON.stringify({
    t, own: 0.3, timer: [156250, 5000, timerCur], cpu: cpu || [['_Total', 0.5, 0.2, 100, 200], ['0,1', 0.5, 0.2, 50, 100], ['0,0', 0.5, 0.2, 50, 100]],
    tr: tr || { ok: true, lost, mods: 100, d: peak(100, dpc[0], dpc[1], over('d')), i: peak(100, isr[0], isr[1], over('i')),
      drv: [[dpc[1], 100, 0, 900, dpc[0], 0], [isr[1], 0, 100, 100, 0, isr[0]]], sp: spikes.map(s => [s[0], s[1], s[2], 0]) },
  })
}
const frames = (n, opts) => Array.from({ length: n }, (_, k) => sampler.parseLine(line(1000 + k * 1000, typeof opts === 'function' ? opts(k) : opts)))

test('the real capture from a Windows 11 desktop parses: counters, timer and a resolved kernel trace', () => {
  assert.strictEqual(PROBE.length, 18)
  const f = PROBE[8]
  assert.strictEqual(f.cores.length, 8)
  assert.deepStrictEqual(f.cores.map(c => c.n), [0, 1, 2, 3, 4, 5, 6, 7])
  assert.strictEqual(f.timer.curMs, 0.5); assert.strictEqual(f.timer.coarsestMs, 15.625)
  assert.ok(f.trace.ok); assert.strictEqual(f.trace.modules, 219); assert.strictEqual(f.trace.lost, 0)
  const r = session.summarize(PROBE, { hz: 144 })
  assert.strictEqual(r.traced, 18); assert.strictEqual(r.dpc.driver, 'ACPI.sys'); assert.strictEqual(r.dpc.maxUs, 2068.1)
  assert.ok(r.drivers.every(d => d.file), 'every routine resolved to a driver file')
  assert.ok(r.drivers.every(d => drivers.lookup(d.file).known), 'every driver of the capture is in the table')
  assert.ok(r.dpc.hist.reduce((a, b) => a + b, 0) === r.dpc.count, 'the buckets add up to the count')
})

test('parser: junk, torn JSON, foreign lines and fatal reports', () => {
  assert.strictEqual(sampler.parseLine('Preparing modules'), null)
  assert.strictEqual(sampler.parseLine(sampler.MARK + '{"t":1,"cpu":['), null)
  assert.strictEqual(sampler.parseLine(sampler.MARK + '{"cpu":[]}'), null)
  assert.deepStrictEqual(sampler.parseLine(sampler.MARK + '{"fatal":"blocked"}'), { fatal: 'blocked' })
  const f = sampler.parseLine(sampler.MARK + JSON.stringify({ t: 5, timer: null, cpu: null, tr: { ok: false, reason: 'weird', code: 7 } }))
  assert.strictEqual(f.cores, null); assert.strictEqual(f.total, null); assert.strictEqual(f.timer, null)
  assert.deepStrictEqual(f.trace, { ok: false, reason: 'failed', code: 7 })
})

test('parser: group instance names, a missing total and path-like driver names', () => {
  assert.strictEqual(sampler.logicalOf('1,3'), 67); assert.strictEqual(sampler.logicalOf('5'), 5); assert.strictEqual(sampler.logicalOf('_Total'), -1)
  const f = sampler.parseLine(line(1000, { cpu: [['1,0', 4, 1, 10, 20], ['0,0', 2, 1, 10, 20]], dpc: [10, 'C:\\evil\\x.sys'] }))
  assert.deepStrictEqual(f.cores.map(c => c.n), [0, 64]); assert.strictEqual(f.total.dpc, 3); assert.strictEqual(f.total.intRate, 40)
  assert.strictEqual(f.trace.dpc.driver, 'x.sys')
})

test('line splitter joins chunks cut anywhere and drops a runaway line', () => {
  const got = []; const split = sampler.createLineSplitter(l => got.push(l), 50)
  split('ab'); split('c\r\nde'); split('f\n'); split('x'.repeat(80)); split('ok\n')
  assert.deepStrictEqual(got, ['abc', 'def', 'ok'])
})

test('the sampler script: only a well formed session name, thresholds as integers, cleanup spares this process', () => {
  const s = sampler.buildScript({ parentPid: 42, session: sampler.sessionName(42, 3), spikeDpcUs: 500.9, spikeIsrUs: -1 })
  assert.match(s, /\[Jylli\.Latency\]::Run\(42, 'Jylli Latency 42-3', 500, 0\)/)
  assert.throws(() => sampler.buildScript({ parentPid: 1, session: "x'; Remove-Item C:\\ #", spikeDpcUs: 1, spikeIsrUs: 1 }))
  assert.match(sampler.cleanupScript(99), /-ne '99'/)
  assert.ok(SOURCE.length < 32000, 'the C# must fit in one environment variable')
  assert.ok(!/\$\{|`/.test(SOURCE), 'nothing in the C# is a template placeholder')
})

test('driver table: exact names, patterns, unknown and unresolved', () => {
  assert.strictEqual(drivers.lookup('nvlddmkm.sys').id, 'nvidia'); assert.strictEqual(drivers.lookup('NVLDDMKM.SYS').tab, 'gpu')
  assert.strictEqual(drivers.lookup('Netwtw10.sys').id, 'intelwifi'); assert.strictEqual(drivers.lookup('rt640x64.sys').id, 'realteknet')
  assert.strictEqual(drivers.lookup('e1d68x64.sys').id, 'intelnet'); assert.strictEqual(drivers.lookup('iaStorAC.sys').id, 'intelrst')
  const u = drivers.lookup('asio_vendor.sys'); assert.deepStrictEqual([u.id, u.tab, u.known], ['unknown', null, false])
  assert.strictEqual(drivers.lookup('').id, 'unresolved')
  for (const [id, , tab] of drivers.TABLE) if (tab) assert.ok(drivers.TAB_PAGE[tab], id + ' links to a real tab')
  assert.strictEqual(new Set(drivers.ids()).size, drivers.ids().length)
})

test('findings: thresholds, one severe stall is a warning, repeats are the bad verdict', () => {
  const calm = session.summarize(frames(20, {}), { hz: 60 })
  assert.deepStrictEqual(calm.findings, []); assert.strictEqual(calm.verdict.id, 'calm')
  const once = session.summarize(frames(20, k => (k === 3 ? { dpc: [2500, 'ndis.sys'], spikes: [[2500, 'd', 'ndis.sys']] } : {})), { hz: 60 })
  assert.deepStrictEqual(once.findings.map(f => f.id), ['dpc-once']); assert.strictEqual(once.verdict.tone, 'warn')
  const twice = session.summarize(frames(20, k => (k < 2 ? { dpc: [2500, 'ndis.sys'], spikes: [[2500, 'd', 'ndis.sys']] } : {})), { hz: 60 })
  assert.strictEqual(twice.findings[0].id, 'dpc-bad'); assert.strictEqual(twice.findings[0].vars.n, 2); assert.strictEqual(twice.verdict.tone, 'danger')
  const huge = session.summarize(frames(20, k => (k === 1 ? { dpc: [F.T.DPC_BAD_US * 2, 'ACPI.sys'], spikes: [[4000, 'd', 'ACPI.sys']] } : {})), { hz: 60 })
  assert.strictEqual(huge.verdict.tone, 'danger')
  const isr = session.summarize(frames(20, k => (k === 1 ? { isr: [700, 'storport.sys'], spikes: [[700, 'i', 'storport.sys']] } : {})), { hz: 60 })
  assert.deepStrictEqual(isr.findings.map(f => f.id), ['isr-warn']); assert.strictEqual(isr.verdict.driver, 'storport.sys')
})

test('findings: a frame-length stall uses the measured refresh rate; repeats name the driver', () => {
  const make = hz => session.summarize(frames(30, k => (k < 4 ? { dpc: [9000, 'nvlddmkm.sys'], spikes: [[9000, 'd', 'nvlddmkm.sys']] } : {})), { hz })
  const fast = make(144); assert.strictEqual(fast.longFrames, 4); assert.ok(fast.findings.some(f => f.id === 'frame-stall'))
  const slow = make(60); assert.strictEqual(slow.longFrames, 0); assert.ok(!slow.findings.some(f => f.id === 'frame-stall'))
  const rep = fast.findings.find(f => f.id === 'repeat'); assert.deepStrictEqual([rep.driver, rep.vars.n], ['nvlddmkm.sys', 4])
})

test('findings: processor load, a single busy processor, a raised timer, lost events', () => {
  const cpu = (a, b) => [['0,0', a, 0, 0, 0], ['0,1', b, 0, 0, 0], ['0,2', 0.1, 0, 0, 0], ['0,3', 0.1, 0, 0, 0]]
  assert.ok(session.summarize(frames(10, { cpu: cpu(14, 0.1) })).findings.some(f => f.id === 'core-load'))
  const hog = session.summarize(frames(10, { cpu: cpu(5, 0.1) })).findings; assert.ok(hog.some(f => f.id === 'core-hog') && !hog.some(f => f.id === 'core-load'))
  assert.ok(session.summarize(frames(10, { timerCur: 10000 })).findings.some(f => f.id === 'timer-raised' && f.vars.ms === 1))
  assert.ok(session.summarize(frames(10, { lost: 12 })).findings.some(f => f.id === 'lost' && f.vars.n === 12))
})

test('counters only: no stall numbers are invented, and the reason is carried', () => {
  const r = session.summarize(frames(10, { tr: { ok: false, reason: 'not-admin', code: 5 } }), { hz: 60 })
  assert.strictEqual(r.traced, 0); assert.strictEqual(r.dpc, null); assert.strictEqual(r.isr, null); assert.strictEqual(r.spikesPerMin, null); assert.deepStrictEqual(r.drivers, [])
  assert.deepStrictEqual(r.trace, { ok: false, reason: 'not-admin', code: 5 }); assert.strictEqual(r.verdict.id, 'counters'); assert.strictEqual(r.findings.find(f => f.id === 'counters').vars.reason, 'not-admin')
  assert.strictEqual(session.rowOf(frames(1, { tr: { ok: false } })[0]).d, null)
  assert.strictEqual(session.summarize(frames(2, {})).verdict.id, 'waiting')
})

test('report: maxima, percentiles, driver totals and shares, kept spikes', () => {
  const r = session.summarize(frames(100, k => ({ dpc: [k === 50 ? 1500 : 100 + (k % 10), 'ndis.sys'], spikes: k === 50 ? [[1500, 'd', 'ndis.sys']] : [] })), { hz: 100 })
  assert.strictEqual(r.dpc.maxUs, 1500); assert.strictEqual(r.dpc.p50Us, 105); assert.strictEqual(r.dpc.p99Us, 109); assert.strictEqual(r.dpc.count, 10000); assert.strictEqual(r.frameMs, 10)
  const nd = r.drivers.find(d => d.file === 'ndis.sys'); assert.strictEqual(nd.totalUs, 90000); assert.strictEqual(nd.share, 0.9); assert.strictEqual(nd.perSec, 100); assert.strictEqual(nd.over, 1)
  assert.strictEqual(r.spikesPerMin, 0.6); assert.strictEqual(r.spikes.length, 1); assert.strictEqual(r.own, 0.3)
  const many = session.createAccumulator(); for (const f of frames(600, { spikes: [[600, 'd', 'a.sys'], [700, 'd', 'a.sys']] })) many.add(f)
  assert.strictEqual(many.report().spikes.length, session.MAX_SPIKES); assert.strictEqual(many.report().spikes[0].us, 700)
})

test('timeline keeps the longest stall of each bucket with its driver', () => {
  const rows = frames(1000, k => ({ dpc: [k === 777 ? 5000 : 50, k === 777 ? 'acpi.sys' : 'ndis.sys'] })).map(session.rowOf)
  const t = session.timeline(rows, 200)
  assert.strictEqual(t.length, 200); assert.strictEqual(t[155].d, 5000); assert.strictEqual(t[155].dd, 'acpi.sys'); assert.strictEqual(t[0].seconds, 5)
})

test('compare: percentile and rate decide; one noisy peak does not; contexts and short recordings are said', () => {
  const doc = (n, opts, tag = { type: 'manual' }) => ({ startedAt: 0, tag, report: session.summarize(frames(n, opts), { hz: 60 }) })
  const bad = doc(120, k => ({ dpc: [1200, 'a.sys'], spikes: k % 10 ? [] : [[1200, 'd', 'a.sys']] }))
  const good = doc(120, { dpc: [150, 'a.sys'] })
  const up = session.compare(bad, good); assert.ok(up.ok); assert.strictEqual(up.headline, 'better'); assert.strictEqual(up.drivers[0].dir, 'better')
  assert.strictEqual(session.compare(good, bad).headline, 'worse')
  const onePeak = doc(120, k => ({ dpc: [k === 5 ? 3000 : 150, 'a.sys'] }))
  const noisy = session.compare(good, onePeak); assert.strictEqual(noisy.headline, 'same'); assert.strictEqual(noisy.rows.find(r => r.key === 'maxDpc').dir, 'worse')
  assert.strictEqual(session.compare(good, doc(10, {})).why, 'short')
  assert.strictEqual(session.compare(good, doc(60, { tr: { ok: false } })).why, 'untraced')
  assert.strictEqual(session.compare(good, doc(120, {}, { type: 'game', gameId: 'x' })).sameContext, false)
})

test('CSV: one row per second, stalls in the last column, formulas and commas made safe', () => {
  const rows = frames(2, k => (k ? { dpc: [900, '=cmd|calc.sys'], spikes: [[900, 'd', 'a,b.sys']] } : {})).map(session.rowOf)
  const csv = session.toCsv(rows).split('\r\n')
  assert.strictEqual(csv[0].split(',').length, 10); assert.strictEqual(csv.length, 4)
  assert.ok(csv[1].startsWith(new Date(1000).toISOString() + ',80,ndis.sys,10,dxgkrnl.sys,100,100,'))
  assert.ok(csv[2].includes("'=cmd|calc.sys")); assert.ok(csv[2].includes('"a,b.sys DPC 900us CPU0"'))
})

test('timer report: the programs holding a faster timer, from a real powercfg report', () => {
  const r = timer.parse(fixture('energy-timer.xml'))
  assert.deepStrictEqual(r.requests.map(x => x.exe), ['SetTimerResolution.exe', 'brave.exe', 'Code.exe', 'fdm.exe'])
  assert.strictEqual(r.requests[0].periodMs, 0.5); assert.ok(!r.requests.some(x => /Device|HarddiskVolume/.test(x.path)))
  assert.ok(r.requests.find(x => x.exe === 'Code.exe').path.startsWith('Users\\…\\'), 'the account name is not shown')
  assert.strictEqual(timer.parse('<EnergyReport/>'), null); assert.strictEqual(timer.parse(''), null)
  assert.deepStrictEqual(timer.args('x.xml'), ['/energy', '/xml', '/duration', '5', '/output', 'x.xml'])
})

test('driver file facts: only plain file names reach a script; answers are cleaned', () => {
  for (const bad of ["a'.sys", 'a b.sys', '..\\x.sys', 'x.sys;calc', 'noext', 'a..sys', '$(x).sys', '']) assert.ok(!driverfile.valid(bad), bad)
  assert.ok(driverfile.valid('nvlddmkm.sys')); assert.throws(() => driverfile.script("a';.sys"))
  const o = driverfile.parse(driverfile.MARK + JSON.stringify({ company: 'Intel(R) Corp®', description: ' x  y ', version: '0.0.0.0', date: 'nope', path: 'C:\\a' }))
  assert.deepStrictEqual(o, { company: 'Intel Corp', description: 'x y', version: '', date: '', path: 'C:\\a' })
  assert.deepStrictEqual(driverfile.parse(driverfile.MARK + 'null'), { missing: true }); assert.strictEqual(driverfile.parse('junk'), null)
})
