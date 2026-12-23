'use strict'
// Reset watch, pure: remembers what was last seen on, and says what is off now. A BIOS update or a cleared CMOS puts settings back to
// factory values without telling anyone. Only real readings count: a missing reading neither records nor reports anything.
const WATCHED = ['memory-profile', 'rebar', 'virt', 'smt', 'secureboot']

const isOn = r => r.state === 'good'
const isOff = r => r.state === 'do' || r.state === 'check' || (r.state === 'info' && r.variant === 'off')

/**
 * @param {object|null} saved  { keys: {rowId: {vars, at}}, bios, lost: [{id, was, at}], since }
 * @returns {{ keys, bios, biosChangedFrom, lost }}
 */
function update(saved, rows, { biosVersion, now }) {
  const prev = saved || {}
  const keys = { ...(prev.keys || {}) }
  const lost = []
  for (const id of WATCHED) {
    const r = rows.find(x => x.id === id)
    const had = keys[id]
    if (!r) continue
    if (isOn(r)) keys[id] = { vars: r.vars, at: had ? had.at : now }
    else if (had && isOff(r)) lost.push({ id, was: had.vars })
  }
  // a BIOS version change stays noted while something is missing, so the message can say what probably did it
  let from = prev.biosChangedFrom || null
  if (prev.bios && biosVersion && prev.bios !== biosVersion) from = prev.bios
  if (!lost.length) from = null
  return { keys, bios: biosVersion || prev.bios || null, biosChangedFrom: from, lost }
}

/** "That was on purpose": stop expecting these. */
function dismiss(saved, ids) {
  const keys = { ...(saved.keys || {}) }
  for (const id of ids) delete keys[id]
  return { ...saved, keys, lost: (saved.lost || []).filter(l => !ids.includes(l.id)), biosChangedFrom: (saved.lost || []).some(l => !ids.includes(l.id)) ? saved.biosChangedFrom : null }
}

module.exports = { update, dismiss, WATCHED }
