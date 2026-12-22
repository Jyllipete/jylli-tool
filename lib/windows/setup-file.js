'use strict'
// "Take this setup with you": the switches set on this PC as a small JSON file, and what loading one would change here. Pure.
// Loading never changes anything by itself: the page shows the plan in the normal review sheet.
const catalog = require('./catalog')

const KIND = 'jylli-windows-setup'
const MAX_BYTES = 64 * 1024
const SET = new Set(['on', 'native', 'restart'])

function build(model, { app = null, now = Date.now() } = {}) {
  const set = model.items.filter(i => !i.retired && i.tier < 3 && SET.has(i.status)).map(i => i.id).sort()
  return { kind: KIND, v: 1, app, exportedAt: new Date(now).toISOString(), set }
}

/** text -> { ok, ids, exportedAt } | { ok:false, reason } */
function parse(text) {
  if (typeof text !== 'string' || text.length > MAX_BYTES) return { ok: false, reason: 'too-large' }
  let d
  try { d = JSON.parse(text.replace(/^\uFEFF/, '')) } catch { return { ok: false, reason: 'not-a-setup' } }
  if (!d || d.kind !== KIND || !Array.isArray(d.set)) return { ok: false, reason: 'not-a-setup' }
  if (d.v !== 1) return { ok: false, reason: 'newer' }
  const ids = [...new Set(d.set.filter(x => typeof x === 'string' && x.length < 60))].slice(0, 200)
  return { ok: true, ids, exportedAt: typeof d.exportedAt === 'string' ? d.exportedAt.slice(0, 10) : null }
}

/** ids from a file against this PC: { apply, already, skipped: [{ id, why }] } */
function plan(model, ids) {
  const byId = Object.fromEntries(model.items.map(i => [i.id, i]))
  const apply = [], skipped = []
  let already = 0
  for (const id of ids) {
    const it = byId[id]
    const skip = why => skipped.push({ id, why })
    if (!catalog.isKnown(id)) skip('unknown')
    else if (!it || it.status === 'absent') skip('not-here')
    else if (it.retired) skip('retired')
    else if (SET.has(it.status)) already++
    else if (it.tier >= 3) skip('expert')
    else if (it.caution) skip('caution')
    else if (it.status === 'unknown') skip('unread')
    else apply.push(id)
  }
  return { apply, already, skipped }
}

module.exports = { KIND, MAX_BYTES, build, parse, plan }
