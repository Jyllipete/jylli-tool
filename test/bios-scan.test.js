'use strict'
// Firmware table parser and the BIOS tab's readings. The fixture is a real scan of an AM5 desktop with the raw table already parsed.
const test = require('node:test')
const assert = require('node:assert/strict')
const smbios = require('../lib/bios/smbios')
const probe = require('../lib/bios/probe')
const identity = require('../lib/bios/identity')
const readings = require('../lib/bios/readings')
const guide = require('../lib/bios/guide')
const FIXTURE = require('./fixtures/bios/scan-am5-desktop.json')

const NOW = Date.parse('2026-12-23')
const scan = patch => { const s = JSON.parse(JSON.stringify(FIXTURE)); if (patch) patch(s); return s }
const build = (patch, extra = {}) => { const s = scan(patch); return readings.build({ scan: s, id: identity.identify(s), now: NOW, ...extra }) }
const row = (out, id) => out.rows.find(r => r.id === id)

// one SMBIOS structure: formatted area (offsets as in the specification) + string set
function struct(type, size, fields, strings = []) {
  const d = Buffer.alloc(size)
  d[0] = type; d[1] = size
  for (const [off, bytes, v] of fields) d.writeUIntLE(v, off, bytes)
  const tail = strings.length ? Buffer.from(strings.join('\0') + '\0\0', 'latin1') : Buffer.from([0, 0])
  return Buffer.concat([d, tail])
}
function table(...list) {
  const body = Buffer.concat([...list, struct(127, 4, [])])
  const head = Buffer.alloc(8); head[1] = 3; head[2] = 6; head.writeUInt32LE(body.length, 4)
  return Buffer.concat([head, body])
}

test('smbios: memory, slots, processor and AGESA are read; serial numbers are not', () => {
  const t = smbios.parse(table(
    struct(1, 27, [[4, 1, 1], [5, 1, 2], [7, 1, 3]], ['ASUS', 'System Product Name', 'SERIAL-SECRET']),
    struct(4, 0x32, [[4, 1, 1], [0x10, 1, 2], [0x14, 2, 5550], [0x18, 1, 0x41], [0x23, 1, 8], [0x24, 1, 6], [0x25, 1, 12], [0x26, 2, 0x10], [0x30, 2, 12]], ['AM5', 'AMD Ryzen 7 9700X']),
    struct(16, 23, [[5, 1, 3], [7, 4, 256 * 1048576], [0x0D, 2, 4]]),
    struct(17, 0x5C, [[0x0C, 2, 0], [0x10, 1, 1], [0x11, 1, 2]], ['DIMM 0', 'P0 CHANNEL A']),
    struct(17, 0x5C, [[0x0C, 2, 16384], [0x10, 1, 1], [0x11, 1, 2], [0x12, 1, 0x22], [0x15, 2, 4800], [0x17, 1, 3], [0x18, 1, 4], [0x1A, 1, 5], [0x20, 2, 6000], [0x26, 2, 1100]], ['DIMM 1', 'P0 CHANNEL A', 'Kingston', 'SERIAL-SECRET', 'KF560C36-16']),
    struct(9, 17, [[4, 1, 1], [5, 1, 0xBD], [6, 1, 13], [7, 1, 4]], ['PCIEX16_1']),
    struct(9, 17, [[4, 1, 1], [5, 1, 0x17], [6, 1, 10], [7, 1, 3]], ['M.2_2(SOCKET3)']),
    struct(40, 11, [[4, 1, 1], [5, 1, 6], [9, 1, 1]], ['AGESA!V9 ComboAm5PI 1.3.0.1d']),
  ))
  assert.equal(t.version, '3.6')
  assert.equal(t.agesa, 'ComboAm5PI 1.3.0.1d')
  assert.deepEqual([t.cpu.cores, t.cpu.coresEnabled, t.cpu.threads, t.cpu.hardwareThreads], [8, 6, 12, true])
  assert.equal(t.memorySlots, 4)
  assert.equal(t.maxMemoryGB, 256)
  assert.deepEqual(t.memory.map(m => m.mb), [0, 16384])
  assert.deepEqual([t.memory[1].type, t.memory[1].speedMT, t.memory[1].configuredMT, t.memory[1].mV, t.memory[1].part], ['DDR5', 4800, 6000, 1100, 'KF560C36-16'])
  assert.deepEqual(t.slots.map(s => [s.bus, s.gen, s.lanes, s.usage]), [['pcie', 4, 16, 'used'], ['m2', null, 4, 'free']])
  assert.ok(!JSON.stringify(t).includes('SERIAL-SECRET'))
})

test('smbios: rubbish and truncated input never throws', () => {
  for (const b of [null, Buffer.alloc(0), Buffer.alloc(8), Buffer.from('not a table at all, just text'), table(struct(17, 8, [])).subarray(0, 14)]) {
    assert.doesNotThrow(() => smbios.parse(b))
  }
})

test('probe: the script only reads, and the raw table never leaves parse()', () => {
  const s = probe.buildScript()
  assert.ok(!/\b(Set-ItemProperty|New-ItemProperty|Remove-Item|Set-Service|Stop-Service|Restart-Computer|bcdedit\s+\/set|shutdown)\b/i.test(s))
  assert.ok(s.length < 20000, 'the script goes to PowerShell on the command line')
  const out = probe.parse('noise\n' + probe.MARK + JSON.stringify({ smbiosB64: table(struct(2, 8, [[4, 1, 1], [5, 1, 2]], ['ASRock', 'B650 Pro RS'])).toString('base64'), acpi: 'IVRS', perf: [146, 3, 3800] }))
  assert.equal(out.smbiosB64, undefined)
  assert.equal(out.tables.board.product, 'B650 Pro RS')
  assert.deepEqual(out.acpi, ['IVRS'])
  assert.deepEqual(out.perf, [[146, 3, 3800]])
  assert.equal(probe.parse('nothing here'), null)
})

test('readings: the captured AM5 desktop reads as set up correctly', () => {
  const out = build()
  for (const id of ['memory-profile', 'channels', 'rebar', 'boost', 'smt', 'cores', 'cppc', 'gpu-slot', 'secureboot', 'tpm', 'sbcert', 'virt', 'bootmode']) assert.equal(row(out, id).state, 'good', id)
  assert.equal(row(out, 'posttime').state, 'info')
  assert.equal(out.facts.agesa, 'ComboAm5PI 1.3.0.1d')
  assert.equal(out.facts.ram.mt, 6000)
  assert.ok(out.presets.every(p => !p.items.length))
})

test('readings: each finding appears from its own reading', () => {
  const jedec = build(s => { for (const m of s.tables.memory) if (m.mb) m.configuredMT = 4800 })
  assert.equal(row(jedec, 'memory-profile').state, 'do')
  assert.ok(jedec.presets.find(p => p.id === 'best').items.includes('memory-profile'))
  assert.equal(row(build(s => { s.smi.bar1MiB = 256 }), 'rebar').state, 'do')
  assert.equal(row(build(s => { s.cpu.threads = 8 }), 'smt').state, 'do')
  const cores = build(s => { s.cpu.coresEnabled = 6; s.tables.cpu.coresEnabled = 6; s.cpu.threads = 12 })
  assert.deepEqual([row(cores, 'cores').state, row(cores, 'cores').vars.off], ['do', 2])
  assert.equal(row(build(s => { s.perf = [[100, 3, 3800]] }), 'boost').variant, 'ceiling')
  assert.equal(row(build(s => { s.perf = [[146, 1, 3800]] }), 'cppc').state, 'check')
  assert.equal(row(build(s => { s.smi.link = 'x, 4, 5, 4, 4, 16' }), 'gpu-slot').variant, 'narrow')
  assert.equal(row(build(s => { s.smi.link = 'x, 3, 5, 4, 16, 16' }), 'gpu-slot').variant, 'slow')
  assert.equal(row(build(s => { s.postMs = 62000 }), 'posttime').variant, 'training')
  assert.equal(row(build(s => { s.tables.memory = s.tables.memory.map(m => ({ ...m, bank: 'P0 CHANNEL A' })) }), 'channels').state, 'check')
  assert.equal(row(build(s => { s.sbCert = { status: 'NotStarted', error: null } }), 'sbcert').state, 'check')
  assert.equal(row(build(s => { s.secureBoot = false; s.services = { vgc: 'Automatic' } }), 'secureboot').state, 'check')
})

test('readings: a missing reading is "not measured", never "good"', () => {
  const out = build(s => {
    s.smi = null; s.perf = []; s.postMs = null; s.tpm = null; s.acpi = []; s.secureBoot = null; s.virtFw = null; s.hypervisorPresent = null; s.uefi = null
    for (const m of s.tables.memory) { m.part = null; if (m.mb) { m.speedMT = null; m.configuredMT = null } }
  })
  for (const id of ['memory-profile', 'rebar', 'boost', 'cppc', 'secureboot', 'tpm', 'virt', 'bootmode', 'posttime']) assert.equal(row(out, id).state, 'unknown', id)
  assert.equal(row(out, 'gpu-slot'), undefined)
})

test('readings: a processor without SMT is never told to switch it on', () => {
  const out = build(s => { s.cpu.name = 'Intel(R) Core(TM) Ultra 7 265K'; s.cpu.vendor = 'GenuineIntel'; s.cpu.cores = 20; s.cpu.coresEnabled = 20; s.cpu.threads = 20; s.tables.cpu = null })
  assert.equal(row(out, 'smt'), undefined)
})

test('readings: nothing critical and no C-state change can enter a preset', () => {
  const opt = (name, labels, current) => ({ key: name, id: name, name, path: [], kind: 'option', current, options: labels.map(l => ({ value: l, label: l })) })
  const settings = [opt('Global C-state Control', ['Enabled', 'Disabled'], 'Disabled'), opt('CPU Core Voltage', ['Auto', '1.45'], 'Auto'), opt('Turbo Boost', ['Enabled', 'Disabled'], 'Disabled')]
  const out = build(null, { settings, writable: true })
  assert.ok(out.presets.every(p => !p.items.includes('cstates')))
  assert.equal(row(out, 'cstates').state, 'check')
  for (const r of out.rows) for (const c of r.changes) assert.ok(!['critical', 'readonly'].includes(c.tier), c.name)
  assert.ok(out.rows.every(r => !r.changes.some(c => /c-state/i.test(c.name) && /disabled/i.test(c.toLabel))))
})

test('guide: a menu path exists only with its source', () => {
  for (const [id, s] of Object.entries(guide.STEPS)) for (const [brand, p] of Object.entries(s.path || {})) assert.ok(guide.SOURCES[p.source], `${id} ${brand}`)
  assert.equal(guide.stepFor('memory-profile', { brand: 'asus', cpuVendor: 'amd' }).set, 'EXPO I')
  assert.equal(guide.stepFor('rebar', { brand: 'msi' }).menu, null)
  assert.equal(guide.stepFor('nothing'), null)
})
