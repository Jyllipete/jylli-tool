'use strict'
// One CitizenFX log -> what happened during that run. Pure. Every time is milliseconds from the start of the log, taken from the
// line's own stamp. The client prints milestones in an order that varies (a connection can start before the game has finished its
// own start-up), so nothing here assumes one: each milestone is looked for on its own and a missing one stays null.
const Sig = require('./signatures')

const STAMP = /^\[\s*(\d+)\]/
const MENU_MIN_MS = 3000          // a shorter pause between start-up and the connection is not "time in the menu"

const MARKS = [
  ['gameUp', /\[b\d{3,5}_[^\]]*\][^/]*\/ /],
  ['coreDone', /Done running INIT_CORE/],
]
// marks that belong to one connection attempt
const STEP = [
  ['handshake', /OnConnectionProgress: Handshaking/],
  ['download', /OnConnectionProgress: (Downloading content|Verifying |Mounted )/],
  ['downloadDone', /OnConnectionProgress: Downloading completed/],
  ['connected', /Received connectOK/],
  ['load', /triggering initial game load/],
  ['inGame', /Done running INIT_SESSION/],
]

/** -> a summary of the run; never throws on a truncated or foreign file (fields are then null). */
function parse(text) {
  const lines = String(text || '').split(/\r?\n/)
  const out = { startedAt: null, endMs: null, build: null, gameUp: null, coreDone: null, code: null, switchedTo: null, gfx: { loaded: [], ignored: [] }, download: null, attempts: [] }
  let cur = null, files = 0, mib = 0
  for (const line of lines) {
    const st = STAMP.exec(line)
    if (!st) continue
    const t = Number(st[1])
    if (out.endMs == null || t > out.endMs) out.endMs = t
    if (out.startedAt == null) { const b = line.indexOf('BEGIN LOGGING AT '); if (b >= 0) { const v = Date.parse(line.slice(b + 17).replace(/\s*---.*$/, '')); if (Number.isFinite(v)) out.startedAt = v - t } }
    if (out.build == null) { const m = /\[b(\d{3,5})_/.exec(line); if (m) out.build = Number(m[1]) }
    for (const [k, re] of MARKS) if (out[k] == null && re.test(line)) out[k] = t
    if (!out.code) { const m = /fivem:\/\/connect\/cfx\.re\/join\/([a-z0-9]{3,12})/i.exec(line); if (m) out.code = m[1].toLowerCase() }
    if (line.includes('Switching from build ')) { const m = /Switching from build \d+ to build (\d+)/.exec(line); if (m) out.switchedTo = Number(m[1]) }
    if (line.includes('graphics mod: ')) {
      const m = /(Loaded|Ignored) graphics mod: (.+?)(?: - |$)/.exec(line)
      if (m) { const list = out.gfx[m[1] === 'Loaded' ? 'loaded' : 'ignored'], n = m[2].trim().replace(/^.*[\\/]/, ''); if (n && !list.includes(n) && list.length < 12) list.push(n) }
    }
    if (line.includes('OnConnectionProgress: Requesting server variables')) {
      if (!cur || cur.inGame != null || cur.download != null || cur.reject != null) out.attempts.push(cur = { vars: t })
      continue
    }
    if (!cur) continue
    for (const [k, re] of STEP) if (cur[k] == null && re.test(line)) cur[k] = t
    if (line.includes('OnConnectionProgress: Verifying ')) {
      const m = /\(\d+ of (\d+) - [\d.]+\/([\d.]+) MiB\)/.exec(line)
      if (m) { files = Math.max(files, Number(m[1])); mib = Math.max(mib, Number(m[2])) }
    }
    if (cur.reject == null && line.includes('OnConnectionError: ')) cur.reject = { at: t, reason: Sig.scrub(line.split('OnConnectionError: ')[1]).replace(/^Connection rejected by server: /, '').replace(/\^\d/g, '').trim().slice(0, 160) }
  }
  if (files || mib) out.download = { files, mib: Math.round(mib) }
  out.found = Sig.scan(lines)
  return out
}

/** The attempt that says most about the run: the first that reached the game, else the last one. */
const mainAttempt = run => run.attempts.find(a => a.inGame != null) || run.attempts[run.attempts.length - 1] || null

/** -> { menuMs|null, toPlayMs|null, playMs|null, joined, rejected|null, phases: [{ id, from, to }] }.
 *  phases: start (to the game being ready) · menu · connect · download · load · play. A phase whose start or end was never
 *  printed is merged into the one before it, never guessed. */
function timeline(run) {
  const a = mainAttempt(run)
  const ready = run.coreDone != null ? run.coreDone : run.gameUp
  const end = run.endMs == null ? 0 : run.endMs
  let menuMs = null
  if (a && ready != null) { const gap = a.vars - ready; menuMs = gap > MENU_MIN_MS ? gap : 0 }
  const joined = !!(a && a.inGame != null)
  const toPlayMs = joined ? Math.max(0, a.inGame - (menuMs || 0)) : null
  const cuts = [['start', 0]]
  if (a) {
    if (menuMs) cuts.push(['menu', ready])
    cuts.push(['connect', a.vars])
    if (a.download != null) cuts.push(['download', a.download])
    const load = a.downloadDone != null ? a.downloadDone : a.load
    if (load != null) cuts.push(['load', load])
    if (a.inGame != null) cuts.push(['play', a.inGame])
  } else if (ready != null) cuts.push(['menu', ready])
  cuts.sort((x, y) => x[1] - y[1])
  const phases = cuts.map(([id, from], i) => ({ id, from, to: i + 1 < cuts.length ? cuts[i + 1][1] : end })).filter(p => p.to > p.from)
  return { menuMs, toPlayMs, playMs: joined ? Math.max(0, end - a.inGame) : null, joined, rejected: a && a.reject && !joined ? a.reject : null, phases }
}

/** The compact record kept in the cache: parse + timeline, without the raw attempts. */
function summarize(text) {
  const run = parse(text), t = timeline(run)
  const { attempts, gameUp, coreDone, ...keep } = run
  return { ...keep, ...t, tries: attempts.length }
}

module.exports = { MENU_MIN_MS, parse, timeline, summarize, mainAttempt }
