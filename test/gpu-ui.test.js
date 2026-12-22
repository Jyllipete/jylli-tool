const test = require('node:test')
const assert = require('node:assert')
const P = require('../js/gpu/pure')
const nvdrs = require('../lib/gpu/nvdrs')

const frame = (o = {}) => ({ t: 1, load: 80, smi: { load: 80, clock: 2400, clockMax: 2850, power: 150, powerLimit: 200, temp: 72, vramUsed: 3000, vramTotal: 12000, reasons: '0x4', ...(o.smi || {}) }, sensor: { tempHot: null, ...(o.sensor || {}) }, mem: { dedicatedMB: 3000 }, eng: { gfx: 80, compute: 0, copy: 3, decode: 0, encode: 0 }, procs: o.procs || [] })

test('readings: a value with its ceiling, nothing invented without a frame', () => {
  const list = P.readings(frame(), { slowdownC: 92 })
  assert.deepStrictEqual(list.map(r => r.id), ['load', 'clock', 'power', 'temp', 'vram'])
  assert.deepStrictEqual([list[1].value, list[1].ceil], ['2.40 GHz', '2.85 GHz'])
  assert.deepStrictEqual([list[2].value, list[2].ceil], ['150 W', '200 W'])
  assert.strictEqual(list[3].value, '72 °C'); assert.strictEqual(list[3].ceil, null, 'no hot-spot sensor, no second number')
  assert.ok(P.readings(null, {}).every(r => r.value === null && r.ceil === null))
})

test('chartModel: clock against its ceiling, a ribbon of what limited each second, share of the busy seconds', () => {
  const frames = [...Array(6).fill(frame()), ...Array(2).fill(frame({ smi: { load: 2, clock: 300, power: 20, reasons: '0x1' }, sensor: {} }))]
  frames.slice(6).forEach(f => { f.load = 2 })
  const m = P.chartModel(frames, {}, 600, 120)
  assert.strictEqual(m.mode, 'clock'); assert.strictEqual(m.ceil, 2850); assert.ok(m.ceilY > 0 && m.ceilY < 120); assert.strictEqual(m.line.length, 1)
  assert.ok(m.ribbon.length >= 2 && m.ribbon.every(r => r.w >= 0 && r.x >= 0 && r.x <= 600))
  assert.strictEqual(m.share.id, 'power'); assert.strictEqual(m.share.pct, 100, 'idle seconds do not count against the share')
  const none = P.chartModel([], {}); assert.deepStrictEqual([none.mode, none.line, none.ribbon, none.share], ['none', [], [], null])
})

test('finderChart: speed against the default limit, the suggestion marked only when there is one', () => {
  const result = { verdict: 'save', default: 250, watts: 220, points: [{ watts: 250, speed: 100 }, { watts: 220, speed: 99 }, { watts: 175, speed: 90 }, { watts: 250, speed: 100 }] }
  const c = P.finderChart(result)
  assert.deepStrictEqual(c.xTicks.map(t => t.watts), [175, 220, 250])
  assert.strictEqual(c.dots.filter(d => d.isPick).length, 1); assert.strictEqual(c.dots.filter(d => d.isDefault).length, 2)
  assert.strictEqual(c.dots[1].speed, 99); assert.ok(c.yLo < 90 && c.yHi > 100)
  assert.ok(!P.finderChart({ ...result, verdict: 'keep-default' }).dots.some(d => d.isPick))
  assert.strictEqual(P.finderChart({ points: [] }), null)
})

test('verdict: bad finding > drift > warning > open > clean', () => {
  const m = { drifted: [], recommendedIds: [] }
  assert.strictEqual(P.verdict(null, []).kind, 'unread')
  assert.deepStrictEqual(P.verdict(m, []), { kind: 'clean', id: null, finding: null, tone: 'ok', vars: { paused: false } })
  assert.strictEqual(P.verdict(m, [], true).tone, 'idle')
  assert.strictEqual(P.verdict({ ...m, recommendedIds: ['a'] }, []).kind, 'open')
  assert.strictEqual(P.verdict({ ...m, drifted: ['a'], recommendedIds: ['a'] }, [{ id: 'x', tone: 'warn', vars: {} }]).kind, 'drift')
  assert.strictEqual(P.verdict(m, [{ id: 'w', tone: 'warn', vars: { n: 2.04 } }, { id: 'b', tone: 'bad', vars: {} }]).id, 'b')
  assert.deepStrictEqual(P.verdict(m, [{ id: 'w', tone: 'warn', vars: { n: 2.04, o: { a: 1 } } }]).vars, { n: 2 })
})

test('the page offers exactly the driver values the engine writes', () => {
  for (const [key, setting] of Object.entries(nvdrs.SETTINGS)) assert.deepStrictEqual(P.CHOICES[key], setting.options.map(o => o.k), key)
  assert.deepStrictEqual(Object.keys(P.CHOICES).sort(), Object.keys(nvdrs.SETTINGS).sort())
  for (const key of P.GLOBAL_SETTINGS) assert.ok(nvdrs.SETTINGS[key].scopes.includes('global'), key)
  for (const key of P.GAME_SETTINGS) assert.ok(nvdrs.SETTINGS[key].scopes.includes('game'), key)
  const caps = P.capChoices(165, 90)
  assert.deepStrictEqual(caps.slice(0, 2), ['default', 'off']); assert.ok(caps.includes(90) && caps.includes(165))
  assert.ok(caps.slice(2).every(n => n >= P.CAP_MIN && n <= P.CAP_MAX))
})

test('actionOf maps every finding action the engine can produce', () => {
  assert.strictEqual(P.actionOf({ action: { kind: 'display' } }).view, 'monitors'); assert.strictEqual(P.actionOf({ action: { kind: 'bios' } }).tab, 'bios')
  assert.strictEqual(P.actionOf({ action: { kind: 'switch', id: 'x' } }).id, 'x'); assert.strictEqual(P.actionOf({ action: { kind: 'reveal', id: 'y' } }).kind, 'reveal'); assert.strictEqual(P.actionOf({ action: { kind: 'url', url: 'u' } }).url, 'u')
  assert.strictEqual(P.actionOf({ action: null }), null); assert.strictEqual(P.actionOf({ action: { kind: 'nope' } }), null)
})

test('identity: only what is known, architecture named', () => {
  assert.deepStrictEqual(P.identity(null), [])
  const c = P.identity({ gpu: { arch: 'rtx40', vramGB: 12, driver: '31.0', irqMode: 'msi' }, smi: { pcieGenMax: 4, pcieWidthMax: 16, rebar: false } })
  assert.deepStrictEqual(c.map(x => x.k), ['arch', 'vram', 'driver', 'pcie', 'rebarOff']); assert.strictEqual(c[0].vars.arch, 'RTX 40 series (Ada)')
  assert.deepStrictEqual(P.identity({ gpu: { name: 'x' } }), [])
})

test('speedOutcome: one figure for what a comparison says', () => {
  assert.strictEqual(P.speedOutcome(null), 'none')
  assert.strictEqual(P.speedOutcome([{ verdict: 'same' }]), 'same')
  assert.strictEqual(P.speedOutcome([{ verdict: 'better' }, { verdict: 'same' }]), 'better')
  assert.strictEqual(P.speedOutcome([{ verdict: 'worse' }]), 'worse')
  assert.strictEqual(P.speedOutcome([{ verdict: 'worse' }, { verdict: 'better' }]), 'mixed')
})

test('displayRows: best rate at the current resolution, below, link-limited, primary first index', () => {
  const d = { device: '\\\\.\\DISPLAY2', monitor: 'Dell', primary: true, cur: { w: 2560, h: 1440, hz: 60 }, modes: [{ w: 2560, h: 1440, hz: 60 }, { w: 2560, h: 1440, hz: 165 }, { w: 1920, h: 1080, hz: 240 }, { w: 2560, h: 1440, hz: 120 }], maxHzAtCur: 165, edidMaxHz: 240 }
  const [r] = P.displayRows([d])
  assert.deepStrictEqual(r.hzs, [165, 120, 60]); assert.strictEqual(r.best, 165); assert.ok(r.below && r.linkLimited); assert.strictEqual(r.index, 2)
  assert.ok(!P.displayRows([{ ...d, cur: { w: 2560, h: 1440, hz: 165 }, edidMaxHz: null }])[0].below)
})

test('engineRows / procRows: ordered, rounded, names without .exe, nothing before a frame', () => {
  assert.deepStrictEqual(P.engineRows(null).map(r => r.v), [null, null, null, null, null])
  assert.deepStrictEqual(P.engineRows(frame()).map(r => r.v), [80, 0, 3, 0, 0])
  const rows = P.procRows(frame({ procs: [{ pid: 1, name: 'dwm.exe', util: 3.4, mb: 90 }, { pid: 2, name: 'game.exe', util: 71.6, mb: 4000 }, { pid: 3, name: 'idle', util: 0, mb: 200 }] }))
  assert.deepStrictEqual(rows.map(r => r.name), ['game', 'dwm', 'idle']); assert.strictEqual(rows[0].util, 72); assert.strictEqual(rows[0].mb, 4000)
  assert.deepStrictEqual(P.procRows(null), [])
})

test('signed', () => {
  assert.strictEqual(P.signed(-50), '−50'); assert.strictEqual(P.signed(1.25, 1), '+1.3'); assert.strictEqual(P.signed(0), '±0'); assert.strictEqual(P.signed(null), null)
})

test('formats', () => {
  assert.strictEqual(P.fmtMB(640), '640 MB'); assert.strictEqual(P.fmtMB(6246), '6.1 GB'); assert.strictEqual(P.fmtMB(null), '–'); assert.strictEqual(P.fmtGHz(2520), '2.52'); assert.strictEqual(P.fmtGHz(0), '–'); assert.strictEqual(P.pct(null), '–')
})
