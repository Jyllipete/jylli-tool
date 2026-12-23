const test = require('node:test')
const assert = require('node:assert')
const Runner = require('../lib/home/run')

const PLAN = { steps: [
  { id: 'restore', effect: 'adds', block: null },
  { id: 'checkup', effect: 'reads', block: null },
  { id: 'drift', effect: 'undo', block: null, ids: ['a', 'b'] },
  { id: 'cleanup', effect: 'permanent', block: null },
] }
const ALL = ['restore', 'checkup', 'drift', 'cleanup']

function make(over = {}) {
  const calls = []
  let disk = null, off = ['a', 'b']
  const deps = {
    state: { read: () => disk, write: v => { disk = JSON.parse(JSON.stringify(v)) } },
    plan: async () => PLAN,
    game: () => false,
    restorePoint: async () => { calls.push('restore'); return { ok: true } },
    checkup: async () => { calls.push('checkup'); return { ok: true, report: { score: 88, findings: [{ severity: 'high' }, { severity: 'low' }] } } },
    drift: async () => ({ ok: true, ids: off.slice() }),
    applyTweaks: async ids => { calls.push('apply:' + ids.join()); off = off.filter(x => !ids.includes(x)); return { ok: true, batchId: 'b1', items: ids.map(id => ({ id, status: 'ok' })) } },
    cleanup: async () => { calls.push('cleanup'); return { ok: true, receipt: { total: 5e8, rows: [{ id: 'x' }, { id: 'y' }], aborted: false } } },
    emit: () => {},
    ...over,
  }
  return { r: Runner.create(deps), calls, disk: () => disk }
}
const by = run => Object.fromEntries(run.steps.map(s => [s.id, s]))

test('a full run: every step in order, each result read back and remembered', async () => {
  const { r, calls, disk } = make()
  const out = await r.start({ ids: ALL })
  assert.strictEqual(out.ok, true)
  assert.deepStrictEqual(calls, ['restore', 'checkup', 'apply:a,b', 'cleanup'])
  const s = by(out.run)
  assert.deepStrictEqual([s.restore.status, s.checkup.status, s.drift.status, s.cleanup.status], ['ok', 'ok', 'ok', 'ok'])
  assert.deepStrictEqual(s.checkup.detail, { score: 88, findings: 2, serious: 1 })
  assert.deepStrictEqual([s.drift.detail.n, s.drift.detail.of, s.drift.undo.batchId], [2, 2, 'b1'])
  assert.strictEqual(s.cleanup.detail.bytes, 5e8)
  assert.strictEqual(out.run.state, 'done')
  assert.strictEqual(disk().current, null)
  assert.strictEqual(r.status().last.id, out.run.id)
})

test('only reviewed, unblocked steps run', async () => {
  const { r, calls } = make()
  await r.start({ ids: ['checkup', 'format-disk'] })
  assert.deepStrictEqual(calls, ['checkup'])
  assert.strictEqual((await r.start({ ids: [] })).error, 'nothing-to-run')
  assert.strictEqual((await r.start({ ids: ['nope'] })).error, 'nothing-to-run')
  const blocked = make({ plan: async () => ({ steps: [{ id: 'restore', effect: 'adds', block: 'admin' }] }) })
  assert.strictEqual((await blocked.r.start({ ids: ['restore'] })).error, 'nothing-to-run')
})

test('no restore point: nothing that changes settings or deletes files runs', async () => {
  const { r, calls } = make({ restorePoint: async () => ({ ok: false, code: 'protection_off' }) })
  const s = by((await r.start({ ids: ALL })).run)
  assert.deepStrictEqual(calls, ['checkup'])
  assert.deepStrictEqual([s.restore.status, s.restore.reason, s.drift.status, s.drift.reason, s.cleanup.status], ['failed', 'protection_off', 'skipped', 'no-restore-point', 'skipped'])
})

test('a failing step does not end the run, and a throwing engine is a failed step', async () => {
  const { r, calls } = make({ checkup: async () => { throw new Error('probe died') } })
  const s = by((await r.start({ ids: ALL })).run)
  assert.deepStrictEqual([s.checkup.status, s.checkup.reason], ['failed', 'probe died'])
  assert.deepStrictEqual(calls, ['restore', 'apply:a,b', 'cleanup'])
})

test('a setting that is still off after applying is not reported as fixed', async () => {
  const { r } = make({ applyTweaks: async ids => ({ ok: true, batchId: 'b2', items: ids.map(id => ({ id, status: 'ok' })) }) })
  const s = by((await r.start({ ids: ['drift'] })).run)
  assert.deepStrictEqual([s.drift.status, s.drift.detail.n, s.drift.detail.stillOff], ['failed', 0, ['a', 'b']])
  assert.deepStrictEqual(s.drift.undo, { batchId: 'b2' }, 'what was written can still be undone')
})

test('stop: the running step is cut short and the rest never start', async () => {
  let release, stopped = false
  const { r, calls } = make({
    checkup: () => new Promise(res => { release = () => res({ ok: false, aborted: true }) }),
    stopCheckup: () => { stopped = true; release() },
  })
  const p = r.start({ ids: ALL })
  while (!release) await new Promise(res => setImmediate(res))
  assert.strictEqual(r.status().running, true)
  assert.strictEqual((await r.start({ ids: ALL })).error, 'busy', 'a second click starts nothing')
  r.stop()
  const out = await p
  assert.strictEqual(stopped, true)
  assert.strictEqual(out.run.state, 'stopped')
  assert.deepStrictEqual(out.run.steps.map(s => s.status), ['ok', 'stopped', 'stopped', 'stopped'])
  assert.deepStrictEqual(calls, ['restore'])
})

test('a game starting mid-run stops later steps from touching the PC', async () => {
  let game = false
  const { r, calls } = make({ game: () => game, checkup: async () => { game = true; return { ok: true, report: { score: 1, findings: [] } } } })
  const s = by((await r.start({ ids: ALL })).run)
  assert.deepStrictEqual([s.drift.status, s.drift.reason, s.cleanup.status], ['skipped', 'game', 'skipped'])
  assert.deepStrictEqual(calls, ['restore'])
  game = true
  assert.strictEqual((await r.start({ ids: ALL })).error, 'game-running')
})

test('a run cut off by the app closing is kept as interrupted, never as done', () => {
  let disk = { current: { id: 'h1', state: 'running', steps: [{ id: 'restore', status: 'ok' }, { id: 'cleanup', status: 'running' }] }, runs: [] }
  const { r } = make({ state: { read: () => disk, write: v => { disk = v } } })
  assert.strictEqual(r.status().last.state, 'interrupted')
  assert.deepStrictEqual(r.status().last.steps.map(s => s.status), ['ok', 'stopped'])
  assert.strictEqual(r.status().running, false)
})

test('cleanup errors are counted, not hidden', async () => {
  const { r } = make({ cleanup: async () => ({ ok: true, receipt: { total: 0, rows: [{ id: 'x', error: 'denied' }] } }) })
  assert.strictEqual(by((await r.start({ ids: ['cleanup'] })).run).cleanup.status, 'failed')
})

test('the cleanup receipt is read in the shape the cleanup engine really builds, stopped or not', async () => {
  const { buildReceipt } = require('../lib/cleanup/receipt')
  for (const aborted of [false, true]) {
    const receipt = { ...buildReceipt([{ id: 'clean-temp', freed: 1405581949, files: 11180 }], {}), aborted }
    const { r } = make({ cleanup: async () => ({ ok: true, receipt, skipped: 4 }) })
    const out = await r.start({ ids: ['cleanup'] })
    const row = out.run.steps.find(s => s.id === 'cleanup')
    assert.strictEqual(row.detail.bytes, 1405581949)
    assert.strictEqual(row.detail.items, 1)
    assert.strictEqual(row.status, aborted ? 'stopped' : 'ok')
  }
})
