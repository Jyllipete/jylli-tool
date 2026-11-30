'use strict'
// History export: the change journal as CSV (one row per recorded value) or JSON, for support tickets and the user's own records. Pure.
const H = require('../js/history/pure')

const COLUMNS = ['time', 'change', 'name', 'source', 'action', 'made by', 'status', 'item', 'before', 'after', 'entry id', 'batch id']

/** Spreadsheet programs run a cell that starts with = + - @ (or a tab / return) as a formula: such text is prefixed with an apostrophe. */
function cell(v) {
  let s = v == null ? '' : String(v)
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s
  return /[",\r\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s
}

const idOf = e => e.control || e.tweakId || ''

/** nameOf(id) -> readable tweak name or null. */
function toCsv(entries, nameOf = () => null) {
  const lines = [COLUMNS.join(',')]
  for (const e of entries || []) {
    const head = [new Date(e.ts).toISOString(), idOf(e), (e.tweakId && nameOf(e.tweakId)) || '', H.sourceOf(e), e.action, e.via, H.statusOf(e)]
    const changes = e.changes && e.changes.length ? e.changes : [null]
    for (const c of changes) {
      const d = c ? H.describe(c) : null
      lines.push([...head, d ? d.label : '', d ? (d.unresolved ? 'not tracked' : d.before) : '', d && !d.unresolved ? d.after : '', e.id, e.batchId || ''].map(cell).join(','))
    }
  }
  return '\uFEFF' + lines.join('\r\n') + '\r\n'     // the mark makes Excel read ä and ö correctly
}

function toJson(entries, meta = {}) {
  return JSON.stringify({ exportedAt: new Date().toISOString(), ...meta, entries: entries || [] }, null, 2) + '\n'
}

module.exports = { toCsv, toJson, cell, COLUMNS }
