'use strict'
// The Scheduler engine: catalog and specs, the scripts it builds, schedule math, receipts, the model, findings, and the service on a fake PC
// (the preview fixture), where every change must be read back before it counts.
const test = require('node:test')
const assert = require('node:assert/strict')
const catalog = require('../lib/scheduler/catalog')
const S = require('../lib/scheduler/scripts')
const O = require('../lib/scheduler/occurrences')
const R = require('../lib/scheduler/receipts')
const M = require('../lib/scheduler/model')
const F = require('../lib/scheduler/findings')
const targets = require('../lib/cleanup/targets')
const { PERSONAL_EXT } = require('../lib/cleanup/walk')
const { isJylliTaskName } = require('../lib/validate')
const fixture = require('../tools/ui-preview/scheduler-fixture')

const H = 3600000, D = 24 * H
const local = (y, mo, d, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime()
const NOW = local(2026, 11, 29, 14, 30)   // a Sunday
const spec = (raw, o) => catalog.normalizeSpec(raw, o)
const daily = (steps, extra = {}) => spec({ steps, when: { kind: 'daily', time: '03:00' }, ...extra }).spec

// ── catalog ──
test('file-cleaning steps are the Cleanup tab\'s own targets, never a Permanent one', () => {
  for (const s of catalog.STEPS.filter(x => x.target)) {
    const t = targets.get(s.target)
    assert.ok(t, s.id)
    assert.notEqual(t.lane, 'permanent', s.id)
    assert.equal(!t.special, true, s.id + ' needs the special runner, which a task does not have')
    assert.equal(s.lane, t.lane === 'safe' ? 'safe' : 'cost', s.id)
    assert.ok(!t.needsService && !t.needsExplorerRestart && !t.skipWhenWuPending, s.id + ' has a condition the task script does not apply')
  }
})
test('a spec keeps only what its schedule uses, in a stable order', () => {
  const a = spec({ steps: ['flush-dns', 'clean-temp', 'clean-temp', 'nonsense'], when: { kind: 'logon', delay: 2, time: '09:00' }, opts: { wake: true, catchUp: true } })
  assert.ok(a.ok)
  assert.deepEqual(a.spec.steps, ['clean-temp', 'flush-dns'])
  assert.deepEqual(a.spec.when, { kind: 'logon', delay: 2 })
  assert.deepEqual(a.spec.opts, { skipGame: true, acOnly: true, wake: false, catchUp: false })
  const w = spec({ steps: ['flush-dns'], when: { kind: 'weekly', time: '7:05', days: [5, 1, 5, 9], every: 3 } }).spec.when
  assert.deepEqual(w, { kind: 'weekly', time: '07:05', days: [1, 5], every: 1 })
})
test('a spec names its mistakes', () => {
  assert.equal(spec({}).errors.steps, 'no_steps')
  assert.equal(spec({ steps: ['flush-dns'] }).errors.when, 'no_kind')
  assert.equal(spec({ steps: ['flush-dns'], when: { kind: 'weekly', time: '03:00', days: [] } }).errors.days, 'no_days')
  assert.equal(spec({ steps: ['flush-dns'], when: { kind: 'daily', time: '25:00' } }).errors.time, 'bad_time')
  assert.equal(spec({ steps: ['clean-downloads'], when: { kind: 'logon' } }).errors.ack, 'ack')
  assert.ok(spec({ steps: ['clean-downloads'], when: { kind: 'logon' }, ack: true }).ok)
})
test('labels lose control characters and line breaks and are bounded', () => {
  const l = catalog.cleanLabel('  a\r\nb\u2028c\u0000d  ' + 'x'.repeat(200))
  assert.ok(!/[\r\n\u2028\u0000]/.test(l))
  assert.equal(l.length, catalog.LABEL_MAX)
})

// ── scripts ──
const everyStep = () => spec({ steps: catalog.STEPS.map(s => s.id), when: { kind: 'weekly', days: [0, 1, 2, 3, 4, 5, 6], time: '23:59', every: 4 }, label: 'ä'.repeat(60), ack: true }).spec
test('the largest possible routine still fits on a command line', () => {
  const games = Array.from({ length: 300 }, (_, i) => `AVeryLongGameExecutableName-${i}.exe`)
  const env = { ...fixture.ENV, USERPROFILE: 'C:\\Users\\' + 'n'.repeat(40), TEMP: 'C:\\Users\\' + 'n'.repeat(40) + '\\AppData\\Local\\Temp', LOCALAPPDATA: 'C:\\Users\\' + 'n'.repeat(40) + '\\AppData\\Local' }
  const { encoded, fits } = S.encodeTask({ name: 'JT_routine_abcdef', spec: everyStep(), env: { ...env, JYLLI_EXCLUDE_FILE: env.LOCALAPPDATA + '\\jt_cleanup_exclude.json' }, games, fs: fixture.FS })   // as the app builds it
  assert.ok(fits && encoded.length <= S.ENCODED_LIMIT, 'encoded ' + encoded.length)
  assert.ok(S.registerScript({ name: 'JT_routine_abcdef', spec: everyStep(), encoded, env, now: NOW }).length < 30000)
})
test('long folder paths shrink the game list instead of failing, keeping the first names', () => {
  const long = 'D:\\' + 'folder-with-a-long-name\\'.repeat(5)
  const env = { ...fixture.ENV, ProgramData: long + 'pd', USERPROFILE: long + 'user', TEMP: long + 'temp', LOCALAPPDATA: long + 'local' }
  const games = ['GTA5.exe', ...Array.from({ length: 300 }, (_, i) => `AVeryLongGameExecutableName-${i}.exe`)]
  const r = S.encodeTask({ name: 'JT_routine_abcdef', spec: everyStep(), env, games, fs: fixture.FS })
  assert.ok(r.fits && r.encoded.length <= S.ENCODED_LIMIT, 'encoded ' + r.encoded.length)
  assert.ok(Buffer.from(r.encoded, 'base64').toString('utf16le').includes("'GTA5'"))
})
test('a task carries its own spec, and it round-trips', () => {
  const s = everyStep()
  const args = '-NoProfile -EncodedCommand ' + S.encodeScript(S.taskScript({ name: 'JT_a_1', spec: s, env: fixture.ENV, fs: fixture.FS }))
  assert.deepEqual(S.decodeSpec(args), s)
  for (const bad of ['', '-EncodedCommand ' + Buffer.from('Remove-Item x', 'utf16le').toString('base64'), '-EncodedCommand ' + Buffer.from('# JJSPEC:' + Buffer.from('{"steps":[]}').toString('base64'), 'utf16le').toString('base64'), '-File x.ps1']) assert.equal(S.decodeSpec(bad), null)
})
test('the task script applies the Cleanup rules and never recurses through links', () => {
  const sc = S.taskScript({ name: 'JT_a_1', spec: daily(['clean-temp', 'clean-errorlogs']), env: fixture.ENV, games: ['GTA5.exe'], fs: fixture.FS })
  const temp = targets.get('clean-temp')
  assert.ok(sc.includes(`Sweep 'clean-temp' @('C:\\Users\\Preview\\AppData\\Local\\Temp','C:\\Windows\\Temp') @() ${temp.minAgeHours} $true $true`), 'temp roots and rules')
  for (const e of PERSONAL_EXT) assert.ok(sc.includes(`'${e}'`), e)
  assert.match(sc, /-band 1024\) \{ continue \}/)
  assert.doesNotMatch(sc, /Remove-Item[^\n]*-Recurse/)
  assert.match(sc, /Receipt 'skipped' 'game'/)
})
test('the drive step lets Windows choose retrim or defragment', () => {
  const sc = S.taskScript({ name: 'JT_a_1', spec: daily(['optimize-drive']), env: fixture.ENV, fs: fixture.FS })
  assert.match(sc, /Optimize-Volume -DriveLetter C -ErrorAction Stop/)
  assert.doesNotMatch(sc, /-Defrag\b(?![^\n]*#)/)
})
test('Downloads: files only, 30 days, folders stay', () => {
  const sc = S.taskScript({ name: 'JT_a_1', spec: daily(['clean-downloads'], { ack: true }), env: fixture.ENV, fs: fixture.FS })
  assert.ok(sc.includes("Sweep 'clean-downloads' @('C:\\Users\\Preview\\Downloads') @() 720 $false $false"))
})
test('no game check when it is switched off', () => {
  const sc = S.taskScript({ name: 'JT_a_1', spec: daily(['flush-dns'], { opts: { skipGame: false } }), env: fixture.ENV, games: ['GTA5.exe'], fs: fixture.FS })
  assert.doesNotMatch(sc, /GTA5|'game'/)
})
test('names from outside never reach a script unquoted or unchecked', () => {
  for (const bad of ["JT_a'; calc; '", 'evil', 'JT_', 'JT_a b']) {
    assert.throws(() => S.taskScript({ name: bad, spec: daily(['flush-dns']), env: fixture.ENV }))
    assert.throws(() => S.removeScript([{ name: bad, path: S.TASK_PATH }]))
  }
  assert.throws(() => S.removeScript([{ name: 'JT_ok', path: '\\Microsoft\\Windows\\' }]))
  assert.throws(() => S.registerScript({ name: 'JT_ok', spec: daily(['flush-dns']), encoded: "x'; calc", env: fixture.ENV }))
  const reg = S.registerScript({ name: 'JT_ok', spec: daily(['flush-dns'], { label: "it's '); calc #" }), encoded: 'QUJD', env: fixture.ENV, now: NOW })
  assert.ok(reg.includes("-Description 'it''s ''); calc #'"))
})
test('new names are unique task names', () => {
  const a = S.newName(['clean-temp']), b = S.newName(['clean-temp'])
  assert.ok(isJylliTaskName(a) && a.startsWith('JT_temp_'))
  assert.notEqual(a, b)
  assert.ok(S.newName(['clean-temp', 'flush-dns']).startsWith('JT_routine_'))
})
test('registration: SYSTEM, a time limit, one instance, conditions from the options', () => {
  const s = spec({ steps: ['flush-dns'], when: { kind: 'weekly', days: [1, 5], time: '22:30', every: 2 }, opts: { wake: true, acOnly: false } }).spec
  const reg = S.registerScript({ name: 'JT_a_1', spec: s, encoded: 'QUJD', env: fixture.ENV, now: NOW, paused: true })
  assert.match(reg, /-UserId 'SYSTEM'/)
  assert.match(reg, /-ExecutionTimeLimit \(New-TimeSpan -Hours 1\) -MultipleInstances IgnoreNew -StartWhenAvailable -WakeToRun -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries/)
  assert.match(reg, /-Weekly -WeeksInterval 2 -DaysOfWeek Monday,Friday -At \(\[datetime\]'2026-11-30T22:30:00'\)/)
  assert.match(reg, /\$tr\.StartBoundary = '2026-11-30T22:30:00'/)   // no time zone: follows the clock through daylight saving
  assert.match(reg, /\nDisable-ScheduledTask/)
  assert.match(reg, /icacls\.exe/)
  assert.match(reg, /unsafe_folder/)
})
test('saving never makes a routine run at once: the first start is in the future', () => {
  for (const when of [{ kind: 'daily', time: '03:00' }, { kind: 'daily', time: '14:30' }, { kind: 'hourly', hours: 6 }, { kind: 'weekly', days: [0], time: '14:00', every: 4 }]) {
    assert.ok(new Date(S.startAt(when, NOW)).getTime() > NOW, JSON.stringify(when))
  }
  assert.equal(S.startAt({ kind: 'weekly', days: [0], time: '15:00', every: 4 }, NOW), '2026-11-29T15:00:00')
})
test('the probe only reads, and tells a failed read from an empty list', () => {
  assert.doesNotMatch(S.probeScript(), /\b(Register|Unregister|Set|New|Remove|Enable|Disable|Start|Stop)-(ScheduledTask|Item|ItemProperty|Service)\b/)
  assert.equal(S.parseProbe(''), null)
  assert.equal(S.parseProbe('JJSCHED:{"ok":false,"tasks":[]}'), null)
  assert.deepEqual(S.parseProbe('JJSCHED:{"ok":true,"admin":true,"defrag":"Ready","tasks":[]}'), { admin: true, defragOn: true, tasks: [] })
  const odd = S.parseProbe('JJSCHED:{"ok":true,"tasks":[{"name":"Other","path":"\\\\"},{"name":"JT_x","path":"\\\\Evil\\\\"}]}')
  assert.deepEqual(odd.tasks, [])
})
test('triggers are compared by local clock time, however Windows writes it', () => {
  const when = { kind: 'daily', time: '03:00' }
  const trig = s => [{ c: 'MSFT_TaskDailyTrigger', s }]
  assert.ok(S.triggerMatches(when, trig('2026-11-30T03:00:00')))
  assert.ok(S.triggerMatches(when, trig(new Date(local(2026, 11, 30, 3)).toISOString())))
  assert.ok(!S.triggerMatches(when, trig('2026-11-30T04:00:00')))
  assert.ok(!S.triggerMatches(when, []))
  assert.ok(S.triggerMatches({ kind: 'weekly', time: '03:00', days: [0, 2], every: 2 }, [{ c: 'MSFT_TaskWeeklyTrigger', s: '2026-11-29T03:00:00', d: 5, w: 2 }]))
  assert.ok(S.triggerMatches({ kind: 'logon', delay: 5 }, [{ c: 'MSFT_TaskLogonTrigger', delay: 'PT5M' }]))
  assert.ok(!S.triggerMatches({ kind: 'startup', delay: 0 }, [{ c: 'MSFT_TaskLogonTrigger', delay: '' }]))
})

// ── schedule math ──
test('daily, weekly and hourly run times', () => {
  assert.deepEqual(O.after({ kind: 'daily', time: '15:00' }, NOW, 2), [local(2026, 11, 29, 15), local(2026, 11, 30, 15)])
  assert.deepEqual(O.after({ kind: 'weekly', time: '03:00', days: [0, 3], every: 1 }, NOW, 3), [local(2026, 12, 2, 3), local(2026, 12, 6, 3), local(2026, 12, 9, 3)])
  assert.deepEqual(O.after({ kind: 'hourly', hours: 6 }, NOW, 2, local(2026, 11, 29)), [local(2026, 11, 29, 18), local(2026, 11, 30, 0)])
  assert.deepEqual(O.after({ kind: 'startup' }, NOW, 3), [])
})
test('every second / fourth week keeps the phase of the start', () => {
  const when = { kind: 'weekly', time: '03:00', days: [1], every: 2 }
  assert.deepEqual(O.after(when, NOW, 2, local(2026, 11, 30, 3)), [local(2026, 11, 30, 3), local(2026, 12, 14, 3)])
  assert.deepEqual(O.after({ ...when, every: 4 }, local(2026, 12, 1), 1, local(2026, 11, 30, 3)), [local(2026, 12, 28, 3)])
})
test('clock time survives daylight-saving changes', () => {
  for (const [y, m, d] of [[2026, 10, 24], [2027, 3, 27]]) {
    const times = O.after({ kind: 'daily', time: '12:00' }, local(y, m, d, 13), 3)
    for (const t of times) assert.equal(new Date(t).getHours(), 12)
  }
})
test('within() starts from Windows\' next run', () => {
  const first = local(2026, 11, 29, 20)
  const got = O.within({ kind: 'daily', time: '20:00' }, NOW, NOW + 3 * D, { first })
  assert.equal(got[0], first)
  assert.equal(got.length, 3)
  assert.equal(O.intervalHours({ kind: 'weekly', days: [1, 4], every: 1 }), 84)
})

// ── receipts ──
const line = o => JSON.stringify({ v: 1, task: 'JT_a', at: new Date(NOW).toISOString(), ms: 5, status: 'ok', steps: [{ id: 'clean-temp', ok: true, freed: 100, files: 2 }], ...o })
test('receipts: bad lines are skipped, numbers are bounded', () => {
  const text = ['garbage', '{"half', '\uFEFF' + line({}), line({ task: 'nope' }), line({ status: 'weird' }), line({ at: 'x' }), line({ steps: { id: 'free-ram', ok: true, memMB: -5 }, status: 'ok' }), ''].join('\r\n')
  const list = R.parse(text)
  assert.equal(list.length, 2)
  assert.equal(list[0].freed, 100)
  assert.equal(list[1].steps[0].memMB, 0)
  assert.equal(R.parse(line({ steps: [{ id: '<img>', ok: true }] }))[0].steps.length, 0)
})
test('receipts: totals, bars and trimming', () => {
  const list = R.parse([line({ at: new Date(NOW - 40 * D).toISOString() }), line({ status: 'skipped', reason: 'game', steps: [] }), line({})].join('\n'))
  assert.deepEqual(R.totals(list, NOW - 30 * D), { runs: 2, ok: 1, failed: 0, skipped: 1, freed: 100, memMB: 0, game: 1 })
  assert.equal(R.bars(list).length, 3)
  assert.equal(R.trimmed(line({}) + '\n'), null)
  const many = Array.from({ length: R.MAX_RECORDS + 1 }, () => line({})).join('\n')
  assert.equal(R.trimmed(many).trim().split('\n').length, R.KEEP_RECORDS)
})

// ── model + findings ──
const task = over => ({ name: 'JT_a', path: S.TASK_PATH, state: 'Ready', spec: daily(['clean-temp']), triggers: [], result: 0, last: new Date(NOW - H).toISOString(), next: new Date(NOW + H).toISOString(), missed: 0, ...over })
test('a routine\'s status comes from its receipt, then from the Windows code', () => {
  assert.equal(M.routine(task(), [], { now: NOW }).state, 'ready')
  assert.equal(M.routine(task({ result: 1 }), [], { now: NOW }).state, 'failed')
  assert.equal(M.routine(task({ result: 0x41303, last: '' }), [], { now: NOW }).lastStatus, 'never')
  assert.equal(M.routine(task({ result: 0x800710E0 }), [], { now: NOW }).lastStatus, 'refused')
  const skipped = R.parse(line({ status: 'skipped', reason: 'game', steps: [], at: new Date(NOW - H).toISOString() }))
  const r = M.routine(task(), skipped, { now: NOW })
  assert.equal(r.lastStatus, 'skipped'); assert.equal(r.lastReason, 'game')
  // an old receipt does not describe a newer run that wrote none
  const old = R.parse(line({ at: new Date(NOW - 5 * D).toISOString() }))
  assert.equal(M.routine(task({ result: 267014 }), old, { now: NOW }).lastStatus, 'stopped')
  assert.equal(M.routine(task({ state: 'Disabled' }), [], { now: NOW }).nextAt, null)
})
test('old tasks are read from their trigger and can be upgraded when the step is known', () => {
  const legacy = task({ name: 'JT_ClearTemp', spec: null, path: '\\', triggers: [{ c: 'MSFT_TaskWeeklyTrigger', s: '2026-11-29T03:00:00', d: 1, w: 1 }] })
  const r = M.routine(legacy, [], { now: NOW, legacyStep: catalog.legacyStep('JT_ClearTemp') })
  assert.deepEqual(r.when, { kind: 'weekly', time: '03:00', days: [0], every: 1 })
  assert.ok(r.upgradable)
  assert.equal(M.routine({ ...legacy, name: 'JT_WindowsUpdate' }, [], { now: NOW, legacyStep: catalog.legacyStep('JT_WindowsUpdate') }).upgradable, false)
  assert.deepEqual(M.whenFromTriggers([{ c: 'MSFT_TaskTimeTrigger', r: 'PT1H' }]), { kind: 'hourly', hours: 1 })
  assert.deepEqual(M.whenFromTriggers([{ c: 'x' }, { c: 'y' }]), { kind: 'other' })
})
test('summary: paused tasks are never "next"', () => {
  const a = M.routine(task({ name: 'JT_a', next: new Date(NOW + 5 * H).toISOString() }), [], { now: NOW })
  const b = M.routine(task({ name: 'JT_b', state: 'Disabled', next: new Date(NOW + H).toISOString() }), [], { now: NOW })
  const s = M.summary([a, b], [], NOW)
  assert.deepEqual([s.total, s.active, s.paused, s.next.id], [2, 1, 1, 'JT_a'])
  assert.equal(M.away([], NOW), null)
})
test('findings use their named thresholds and offer a real fix', () => {
  const mk = (name, steps, when, over = {}) => M.routine(task({ name, spec: spec({ steps, when }).spec, ...over }), [], { now: NOW })
  const list = [
    mk('JT_a', ['clean-nvidia'], { kind: 'daily', time: '03:00' }),
    mk('JT_b', ['free-ram'], { kind: 'hourly', hours: 4 }, { result: 5 }),
    mk('JT_c', ['free-ram', 'optimize-drive'], { kind: 'weekly', days: [1], time: '03:00' }, { missed: 1 }),
    mk('JT_d', ['free-ram'], { kind: 'weekly', days: [2], time: '03:00' }),
  ]
  list[2].opts.wake = false
  const f = F.build({ routines: list, defragOn: true })
  const kinds = f.map(x => x.kind)
  assert.deepEqual(kinds[0], 'failing')
  for (const k of ['shaderOften', 'ramOften', 'missed', 'duplicate', 'windowsDefrag']) assert.ok(kinds.includes(k), k)
  assert.equal(f.find(x => x.kind === 'failing').dismissible, false)
  assert.deepEqual(F.verdict(list, f), { kind: 'attention', tone: 'danger', n: 3 })   // an info finding (the shared step) is not "attention"
  const hidden = F.build({ routines: list, defragOn: true, dismissed: f.map(x => x.id) })
  assert.deepEqual(hidden.map(x => x.kind), ['failing'])
  assert.equal(F.build({ routines: [mk('JT_w', ['clean-nvidia'], { kind: 'weekly', days: [1], time: '03:00' })] }).length, 0)
  // a weekly tune-up and a sign-in tidy are a normal pair; two weekly ones sharing two steps are reported once
  const week = { kind: 'weekly', days: [1], time: '03:00' }
  assert.equal(F.build({ routines: [mk('JT_x', ['clean-temp'], week), mk('JT_y', ['clean-temp'], { kind: 'logon' })] }).length, 0)
  assert.deepEqual(F.build({ routines: [mk('JT_x', ['clean-temp', 'flush-dns'], week), mk('JT_y', ['clean-temp', 'flush-dns'], week)] }).map(x => x.kind), ['duplicate'])
  assert.equal(F.verdict([], []).kind, 'none')
})

// ── service on the fake PC ──
const rig = (state = 'first', extra = {}) => {
  let t = NOW
  const timers = []
  const rg = fixture.build(state, extra.premium !== false, { now: () => t, later: (fn, ms) => timers.push({ fn, ms }), schedule: (fn, ms) => timers.push({ fn, ms, task: true }), runMs: 3000 })
  const advance = async ms => { t += ms; const due = timers.splice(0); for (const x of due.sort((a, b) => !!b.task - !!a.task)) await x.fn() }
  return { ...rg, advance, now: () => t, timers }
}
const raw = (over = {}) => ({ steps: ['clean-temp', 'flush-dns'], when: { kind: 'weekly', days: [0], time: '03:00' }, label: 'Mine', ...over })

test('free accounts get premium_required from every method and nothing is sent to Windows', async () => {
  const h = rig('full', { premium: false })
  for (const r of [await h.svc.scan(), await h.svc.preview(raw()), await h.svc.create(raw()), await h.svc.remove(['JT_a']), await h.svc.runNow('JT_a'), h.svc.history('JT_a'), h.svc.ack()]) assert.equal(r.error, 'premium_required')
  assert.equal(h.pc.scripts.length, 0)
})
test('a failed read is an error, never an empty list', async () => {
  const h = rig('fail')
  const r = await h.svc.scan()
  assert.equal(r.ok, false); assert.equal(r.error, 'unread')
})
test('create: registered, read back, listed with its own spec', async () => {
  const h = rig()
  const r = await h.svc.create(raw())
  assert.ok(r.ok, JSON.stringify(r))
  const x = r.snapshot.routines.find(a => a.id === r.id)
  assert.equal(x.label, 'Mine'); assert.deepEqual(x.steps, ['clean-temp', 'flush-dns']); assert.ok(x.nextAt > NOW)
  assert.ok(h.events.some(e => e.ch === 'sched2-changed'))
})
test('create twice keeps both (the old tab replaced the first one)', async () => {
  const h = rig()
  await h.svc.create(raw()); await h.svc.create(raw())
  assert.equal((await h.svc.scan({ force: true })).routines.length, 2)
})
test('create reports what Windows did not confirm', async () => {
  const h = rig(); h.pc.dropWrites = true
  assert.equal((await h.svc.create(raw())).error, 'not_confirmed')
  const h2 = rig(); h2.pc.deny = true
  assert.equal((await h2.svc.create(raw())).error, 'register_failed')
  const h3 = rig('noadmin')
  assert.equal((await h3.svc.create(raw())).error, 'not_admin')
  assert.equal((await rig().svc.create(raw({ steps: [] }))).errors.steps, 'no_steps')
})
test('update keeps the task, its paused state and its history', async () => {
  const h = rig('full')
  const paused = (await h.svc.scan()).routines.find(x => !x.enabled)
  const r = await h.svc.update(paused.id, raw({ label: 'Renamed' }))
  assert.ok(r.ok, JSON.stringify(r))
  const x = r.snapshot.routines.find(a => a.id === paused.id)
  assert.equal(x.enabled, false); assert.equal(x.label, 'Renamed'); assert.ok(x.bars.length > 0)
  assert.equal((await h.svc.update('JT_missing_1', raw())).error, 'not_found')
})
test('pause, resume and delete are confirmed by a new read', async () => {
  const h = rig('full')
  const ids = (await h.svc.scan()).routines.map(r => r.id).slice(0, 2)
  const p = await h.svc.toggle(ids, false)
  assert.ok(p.ok); assert.equal(p.snapshot.routines.filter(r => ids.includes(r.id) && !r.enabled).length, 2)
  const d = await h.svc.remove(ids)
  assert.ok(d.ok); assert.equal(d.snapshot.routines.filter(r => ids.includes(r.id)).length, 0)
  const na = rig('noadmin'); const one = (await na.svc.scan()).routines[0].id
  assert.equal((await na.svc.toggle([one], false)).error, 'not_admin')
  const rest = d.snapshot.routines[0].id
  h.pc.dropWrites = true
  const f = await h.svc.remove([rest])
  assert.equal(f.ok, false); assert.deepEqual(f.failed.map(x => x.id), [rest])
  assert.equal((await h.svc.remove(['Microsoft\\x'])).error, 'invalid')
})
test('upgrade: the new routine first, then the old task goes; a failure keeps the old one', async () => {
  const h = rig('legacy')
  const before = await h.svc.scan()
  assert.equal(before.routines.filter(r => r.origin === 'legacy').length, 3)
  const r = await h.svc.upgrade('JT_ClearTemp')
  assert.ok(r.ok, JSON.stringify(r))
  const made = r.snapshot.routines.find(x => x.id === r.id)
  assert.deepEqual([made.origin, made.when.kind, made.steps[0], made.opts.skipGame], ['jylli', 'startup', 'clean-temp', true])
  assert.ok(!r.snapshot.routines.some(x => x.id === 'JT_ClearTemp'))
  h.pc.deny = true
  const bad = await h.svc.upgrade('JT_FlushDNS')
  assert.equal(bad.ok, false)
  assert.ok((await h.svc.scan({ force: true })).routines.some(x => x.id === 'JT_FlushDNS'))
  assert.equal((await h.svc.upgrade('JT_WindowsUpdate')).error, 'not_upgradable')
})
test('run now: started, watched until it ends, reported with its receipt', async () => {
  const h = rig('full')
  const id = (await h.svc.scan()).routines.find(r => r.enabled).id
  assert.ok((await h.svc.runNow(id)).ok)
  assert.equal((await h.svc.runNow(id)).error, 'running')
  assert.ok((await h.svc.scan({ force: true })).watching.includes(id))
  await h.advance(1000)
  await h.advance(8000)
  const done = h.events.find(e => e.ch === 'sched2-run' && e.p.phase === 'done')
  assert.ok(done, 'done event')
  assert.equal(done.p.receipt.status, 'ok')
  assert.ok(done.p.receipt.freed > 0)
  assert.deepEqual((await h.svc.scan({ force: true })).watching, [])
})
test('history, "while you were away" and dismissing', async () => {
  const h = rig('full')
  const s = await h.svc.scan()
  assert.ok(s.away.runs > 0)
  assert.equal(h.svc.ack().snapshot.away, null)
  const hist = h.svc.history(s.routines[0].id)
  assert.ok(hist.runs.length > 0 && hist.runs[0].at >= hist.runs[hist.runs.length - 1].at)
  const f = rig('failing')
  const found = (await f.svc.scan()).findings
  const soft = found.find(x => x.dismissible), hard = found.find(x => !x.dismissible)
  assert.ok(!f.svc.dismiss(soft.id).snapshot.findings.some(x => x.id === soft.id))
  assert.equal(f.svc.dismiss(hard.id).ok, false)
})
test('preview names the folders and rules for this PC', async () => {
  const h = rig()
  const p = await h.svc.preview(raw({ steps: ['clean-temp', 'clean-downloads', 'flush-dns'] }))
  assert.equal(p.errors.ack, 'ack')
  assert.equal(p.runs.length, 3)
  const temp = p.touches.find(t => t.id === 'clean-temp')
  assert.equal(temp.hours, 24); assert.equal(temp.protect, true); assert.ok(temp.paths.some(x => x.path.endsWith('Temp')))
  assert.equal(p.touches.find(t => t.id === 'flush-dns').paths, undefined)
  assert.ok(p.games > 0)
})
test('a routine keeps its colour when others come and go', async () => {
  const h = rig('full')
  const before = Object.fromEntries((await h.svc.scan()).routines.map(r => [r.id, r.colour]))
  assert.equal(new Set(Object.values(before)).size, 4, 'four routines, four colours')
  const made = await h.svc.create(raw())
  for (const r of made.snapshot.routines) if (r.id !== made.id) assert.equal(r.colour, before[r.id], r.id)
  assert.ok(!Object.values(before).includes(made.snapshot.routines.find(r => r.id === made.id).colour))
})
test('only one change runs at a time', async () => {
  const h = rig()
  const [a, b] = await Promise.all([h.svc.create(raw()), h.svc.create(raw())])
  assert.equal([a, b].filter(x => x.ok).length, 1)
  assert.ok([a, b].some(x => x.error === 'busy'))
})
