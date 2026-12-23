'use strict'
// An imported BIOS export (pure): what may be read, what is kept, how it compares with this PC and with an earlier export.
// Imported values are a picture of the day of the export. They never count as current readings (no advice, rows or visit results).
const MAX_BYTES = 2 * 1024 * 1024
const MAX_SETTINGS = 5000

/** Refusals that need no parsing. Returns an error id or null. */
function precheck({ name, size }) {
  if (/\.cmo$/i.test(String(name || ''))) return 'asus_cmo'
  if (!(size > 0)) return 'asus_empty'
  if (size > MAX_BYTES) return 'asus_too_large'
  return null
}

const text = v => String(v == null ? '' : v).slice(0, 300)

/** The stored record from a parse result. `fileTime` is used (and labelled) only when the file itself carries no date. */
function record(parsed, { fileTime, now }) {
  const h = parsed.header || {}
  const inFile = Number.isFinite(Date.parse(h.date)) ? Date.parse(h.date) : null
  return {
    at: now, date: inFile || fileTime || null, dateFrom: inFile ? 'export' : 'file',
    board: h.board ? text(h.board) : null, biosVersion: h.biosVersion ? text(h.biosVersion) : null,
    settings: (parsed.settings || []).slice(0, MAX_SETTINGS).filter(s => s && s.name).map(s => ({ path: (s.path || []).map(text), name: text(s.name), value: text(s.value) })),
  }
}

const norm = v => String(v || '').toLowerCase().replace(/[^a-z0-9]+/g, '')
const same = (a, b) => (!norm(a) || !norm(b) ? 'unknown' : norm(a) === norm(b) ? 'same' : 'different')

/** Does the file belong to this PC as it is now? 'unknown' is never treated as a match or a difference. */
function mismatch(rec, pc) {
  return { board: same(rec.board, pc.board), bios: same(rec.biosVersion, pc.biosVersion), pcBoard: pc.board || null, pcBiosVersion: pc.biosVersion || null }
}

const otherBoard = (a, b) => same(a.board, b.board) === 'different'

/** What changed between two exports. A repeated name whose count differs cannot be lined up and is listed as unclear. */
function diff(older, newer) {
  const group = rec => {
    const m = new Map()
    for (const s of rec.settings) {
      const k = JSON.stringify([s.path, s.name])
      if (!m.has(k)) m.set(k, [])
      m.get(k).push(s)
    }
    return m
  }
  const a = group(older), b = group(newer)
  const out = { changed: [], added: [], removed: [], unclear: [] }
  for (const [k, list] of b) {
    const was = a.get(k)
    const { name, path } = list[0]
    if (!was) out.added.push(...list.map(s => ({ name, path, to: s.value })))
    else if (was.length !== list.length) out.unclear.push({ name, path })
    else list.forEach((s, i) => { if (s.value !== was[i].value) out.changed.push({ name, path, from: was[i].value, to: s.value }) })
  }
  for (const [k, list] of a) if (!b.has(k)) out.removed.push(...list.map(s => ({ name: s.name, path: s.path, from: s.value })))
  return out
}

module.exports = { precheck, record, mismatch, diff, otherBoard, MAX_BYTES, MAX_SETTINGS }
