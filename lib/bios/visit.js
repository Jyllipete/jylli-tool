'use strict'
// The BIOS visit, as pure rules: what was planned, whether the PC has restarted since, and what actually took effect.
// A result comes only from a fresh reading. No reading = "cannot be read", never "done".
const BOOT_SLACK_MS = 120000   // LastBootUpTime moves by a few seconds between reads; a real restart moves it by far more

const rebooted = (visit, lastBoot) => !!(lastBoot && visit.boot && lastBoot - visit.boot > BOOT_SLACK_MS)

/** A new visit from the rows on screen. Only rows the tab offers a visit for, and only ids it really has. */
function plan(rows, ids, { now, lastBoot }) {
  const items = []
  for (const id of [...new Set(ids || [])]) {
    const r = rows.find(x => x.id === id && x.visit)
    if (r) items.push({ id: r.id, before: { state: r.state, variant: r.variant, vars: r.vars }, changes: (r.changes || []).map(c => ({ key: c.key, id: c.id, name: c.name, value: c.value, toLabel: c.toLabel })), applied: false })
  }
  if (!items.length) return null
  return { id: now, at: now, boot: lastBoot || null, restartAsked: null, items, speedBefore: null, speedAfter: null, mem: null }
}

/** 'ready' (planned) | 'waiting' (restart asked, not happened yet) | 'back' (the PC has started again since the plan) */
function stage(visit, lastBoot) {
  if (!visit) return null
  if (rebooted(visit, lastBoot)) return 'back'
  return visit.restartAsked ? 'waiting' : 'ready'
}

function resultOf(item, rows, settings) {
  // a change with a readable setting is checked against that exact value
  if (item.changes && item.changes.length && settings && settings.length) {
    const found = item.changes.map(c => ({ c, s: settings.find(x => x.key === c.key) }))
    if (found.every(f => f.s)) return found.every(f => f.s.current === f.c.value) ? 'applied' : 'not'
  }
  const r = rows.find(x => x.id === item.id)
  if (!r || r.state === 'unknown') return 'unreadable'
  if (r.state === 'good') return 'applied'
  if (r.state === 'info' && item.id === 'posttime') return 'applied'   // no longer slow
  return 'not'
}

/** @returns {{ items: [{id, result}], applied, not, unreadable, verdict: 'all'|'part'|'none'|'unreadable' }} */
function results(visit, rows, settings) {
  const items = visit.items.map(i => ({ id: i.id, result: resultOf(i, rows, settings) }))
  const n = k => items.filter(x => x.result === k).length
  const applied = n('applied'), not = n('not'), unreadable = n('unreadable')
  const verdict = not === 0 && applied === 0 ? 'unreadable' : not === 0 ? 'all' : applied === 0 ? 'none' : 'part'
  return { items, applied, not, unreadable, verdict }
}

/** Rows a memory check should follow: anything that changes how memory runs. */
const touchesMemory = visit => !!visit && visit.items.some(i => i.id === 'memory-profile' || i.id === 'posttime')

module.exports = { plan, stage, results, rebooted, touchesMemory, BOOT_SLACK_MS }
