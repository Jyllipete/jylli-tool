'use strict'
// Parser for the raw SMBIOS table Windows hands out (GetSystemFirmwareTable 'RSMB', no admin needed). Pure.
// Privacy: the table carries serial numbers, asset tags and the system UUID. Those fields are never read here, and nothing but the
// fields below leaves this file. Layout: DMTF DSP0134 3.6.0.

const OUT_OF_SPEC = /^(unknown|to be filled.*|default string|not specified|none|n\/?a|0+|\.+)$/i
const clean = s => { const t = String(s || '').replace(/[\x00-\x1f]+/g, ' ').trim(); return t && !OUT_OF_SPEC.test(t) ? t : null }

/** raw RawSMBIOSData buffer -> [{ type, data: Buffer, strings: [] }] */
function structures(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 8) return []
  const len = Math.min(buf.readUInt32LE(4), buf.length - 8)
  const t = buf.subarray(8, 8 + len)
  const out = []
  let off = 0
  while (off + 4 <= t.length) {
    const type = t[off], size = t[off + 1]
    if (size < 4 || off + size > t.length) break
    const data = t.subarray(off, off + size)
    let p = off + size
    const strings = []
    // the string set ends with a double zero; a structure without strings is followed by two zeros at once
    while (p < t.length) {
      let e = p
      while (e < t.length && t[e] !== 0) e++
      if (e === p) { p++; break }
      strings.push(t.toString('latin1', p, e))
      p = e + 1
    }
    if (!strings.length) p++
    out.push({ type, data, strings })
    if (type === 127) break
    off = p
  }
  return out
}

const u8 = (s, o) => (o < s.data.length ? s.data[o] : null)
const u16 = (s, o) => (o + 2 <= s.data.length ? s.data.readUInt16LE(o) : null)
const u32 = (s, o) => (o + 4 <= s.data.length ? s.data.readUInt32LE(o) : null)
const str = (s, o) => { const i = u8(s, o); return i ? clean(s.strings[i - 1]) : null }

// count fields: byte, with a word field for values above 254
function count(s, byteOff, wordOff) {
  const b = u8(s, byteOff)
  if (b == null) return null
  if (b === 0xFF) { const w = u16(s, wordOff); return w && w !== 0xFFFF ? w : null }
  return b || null
}

function processor(s) {
  const status = u8(s, 0x18)
  if (status != null && !(status & 0x40)) return null   // socket not populated
  const chars = u16(s, 0x26)
  return {
    socket: str(s, 4), name: str(s, 0x10), maxMHz: u16(s, 0x14) || null,
    cores: count(s, 0x23, 0x2A), coresEnabled: count(s, 0x24, 0x2C), threads: count(s, 0x25, 0x2E),
    threadsEnabled: u16(s, 0x30) || null,
    hardwareThreads: chars == null ? null : !!(chars & 0x10),
  }
}

// Slot Type codes (7.10.1): the PCIe generation and lane count are part of the code
const PCIE_WIDTHS = [null, 1, 2, 4, 8, 16]
function slotType(code) {
  if (code >= 0xA5 && code <= 0xAA) return { bus: 'pcie', gen: 1, lanes: PCIE_WIDTHS[code - 0xA5] }
  if (code >= 0xAB && code <= 0xB0) return { bus: 'pcie', gen: 2, lanes: PCIE_WIDTHS[code - 0xAB] }
  if (code >= 0xB1 && code <= 0xB6) return { bus: 'pcie', gen: 3, lanes: PCIE_WIDTHS[code - 0xB1] }
  if (code >= 0xB8 && code <= 0xBD) return { bus: 'pcie', gen: 4, lanes: PCIE_WIDTHS[code - 0xB8] }
  if (code >= 0xBE && code <= 0xC3) return { bus: 'pcie', gen: 5, lanes: PCIE_WIDTHS[code - 0xBE] }
  if (code >= 0x14 && code <= 0x17) return { bus: 'm2', gen: null, lanes: null, wifi: code <= 0x15 }
  return { bus: 'other', gen: null, lanes: null }
}
// Slot Data Bus Width (7.10.2)
const BUS_WIDTH = { 8: 1, 9: 2, 10: 4, 11: 8, 12: 12, 13: 16, 14: 32 }
const USAGE = { 3: 'free', 4: 'used' }

function slot(s) {
  const code = u8(s, 5), name = str(s, 4)
  const t = slotType(code)
  if (t.bus !== 'pcie' && name && /m\.?2/i.test(name)) t.bus = 'm2'
  if (t.bus === 'other' && name && /pci/i.test(name)) t.bus = 'pcie'
  const wifi = !!t.wifi || (t.bus === 'm2' && /wifi|wlan|wireless/i.test(name || ''))
  return { name, bus: t.bus, wifi, gen: t.gen, lanes: BUS_WIDTH[u8(s, 6)] || t.lanes || null, usage: USAGE[u8(s, 7)] || null }
}

// Memory Device types (7.18.2) that matter here
const MEM_TYPE = { 0x18: 'DDR3', 0x1A: 'DDR4', 0x1B: 'LPDDR', 0x1C: 'LPDDR2', 0x1D: 'LPDDR3', 0x1E: 'LPDDR4', 0x22: 'DDR5', 0x23: 'LPDDR5' }

function memory(s) {
  const size = u16(s, 0x0C)
  let mb = null
  if (size === 0) mb = 0
  else if (size === 0x7FFF) mb = (u32(s, 0x1C) || 0) & 0x7FFFFFFF
  else if (size != null && size !== 0xFFFF) mb = size & 0x8000 ? Math.round((size & 0x7FFF) / 1024) : size
  const speed = (wordOff, extOff) => { const v = u16(s, wordOff); if (v === 0xFFFF) return u32(s, extOff) || null; return v || null }
  return {
    slot: str(s, 0x10), bank: str(s, 0x11), mb, type: MEM_TYPE[u8(s, 0x12)] || null,
    // "Speed" is what the module can do as the firmware describes it; "configured" is what it runs at
    speedMT: speed(0x15, 0x54), configuredMT: speed(0x20, 0x58), maker: str(s, 0x17), part: str(s, 0x1A),
    mV: u16(s, 0x26) || null,
  }
}

/** raw buffer -> what the BIOS tab uses, or null when the table is unreadable. */
function parse(buf) {
  const list = structures(buf)
  if (!list.length) return null
  const one = type => list.find(s => s.type === type)
  const out = {
    version: `${buf[1]}.${buf[2]}`,
    bios: null, board: null, system: null, cpu: null, memory: [], memorySlots: null, maxMemoryGB: null, slots: [], agesa: null,
  }
  const b = one(0)
  if (b) out.bios = { vendor: str(b, 4), version: str(b, 5), date: str(b, 8) }
  const sys = one(1)
  if (sys) out.system = { maker: str(sys, 4), product: str(sys, 5) }   // serial number and UUID deliberately not read
  const bb = one(2)
  if (bb) out.board = { maker: str(bb, 4), product: str(bb, 5), version: str(bb, 6) }
  const p = list.filter(s => s.type === 4).map(processor).find(Boolean)
  if (p) out.cpu = p
  const arrays = list.filter(s => s.type === 16 && u8(s, 5) === 3)   // use = system memory
  if (arrays.length) {
    out.memorySlots = arrays.reduce((n, a) => n + (u16(a, 0x0D) || 0), 0) || null
    const kb = arrays.reduce((n, a) => n + (u32(a, 7) === 0x80000000 ? 0 : u32(a, 7) || 0), 0)
    out.maxMemoryGB = kb ? Math.round(kb / 1048576) : null
  }
  out.memory = list.filter(s => s.type === 17).map(memory)
  out.slots = list.filter(s => s.type === 9).map(slot)
  for (const s of list) {
    const hit = s.strings.find(x => /AGESA/i.test(x))
    if (hit) { out.agesa = clean(hit.replace(/^\s*AGESA[!\s]*(V\d\s+)?/i, '')); break }
  }
  return out
}

module.exports = { parse, structures, slotType }
