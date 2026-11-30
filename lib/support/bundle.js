'use strict'
// The support bundle: one readable text file with what a helper needs, and nothing about the person. Pure; main.js gathers the input.
// This file is the ONLY place that decides what a bundle contains. Every line goes through lib/privacy.js redact(). English on purpose:
// the people who read it support both languages. docs/SUPPORT_EVIDENCE.md lists what is in and what is out: keep it in step.
const { redact } = require('../privacy')
const History = require('../../js/history/pure')

const SECTIONS = ['header', 'system', 'account', 'health', 'changes', 'settings', 'log']
const TITLES = { header: 'Jylli Tool support bundle', system: 'Hardware and Windows', account: 'Account', health: 'Health', changes: 'Recent changes', settings: 'Settings', log: 'Activity log' }
const MAX_BYTES = 512 * 1024
const MAX_CHANGES = 200
const MAX_VALUES = 8
const MAX_LINE = 2000

const yes = v => (v == null ? 'unknown' : v ? 'yes' : 'no')
const iso = ts => { const d = new Date(ts); return ts && !Number.isNaN(d.getTime()) ? d.toISOString() : 'unknown time' }
const short = (v, n = 200) => { const s = typeof v === 'string' ? v : JSON.stringify(v); return s == null ? '' : s.length > n ? s.slice(0, n) + '…' : s }

function system(i) {
  const s = i.system || {}
  return [
    `Windows: ${s.winVer || 'unknown'}`, `CPU: ${s.cpu || 'unknown'}`, `Memory: ${s.ram || 'unknown'}`, `GPU: ${s.gpu || 'unknown'}`, `System drive: ${s.diskType || 'unknown'}`,
    `Laptop: ${yes(s.isLaptop)}`, `On Wi-Fi: ${yes(s.isWifi)}`, `FiveM installed: ${yes(s.hasFiveM)}`, `Hours since Windows started: ${s.uptimeHours == null ? 'unknown' : s.uptimeHours}`,
    `Running as administrator: ${yes(s.admin)}`,
  ]
}

function health(i) {
  const out = []
  const d = i.diagnostics
  if (!d) out.push('Diagnostics: no checkup has been run')
  else {
    out.push(`Diagnostics: ${d.mode || 'quick'} checkup ${iso(d.takenAt)}, score ${d.score == null ? 'unknown' : d.score}`)
    if (d.grades) out.push('  grades: ' + Object.entries(d.grades).map(([k, v]) => `${k}=${short(v && typeof v === 'object' ? v.score ?? v.grade ?? v : v, 24)}`).join(' '))
    for (const f of (d.findings || []).slice(0, 60)) {
      const { id, severity, ...rest } = f
      out.push(`  [${severity || '?'}] ${id}${Object.keys(rest).length ? ' ' + short(rest, 220) : ''}`)
    }
    if (!(d.findings || []).length) out.push('  no findings')
  }
  const runs = Object.entries((i.fixRuns) || {})
  out.push(runs.length ? 'Fixes run:' : 'Fixes run: none')
  for (const [id, r] of runs) out.push(`  ${id}: ${r.status}, ${r.ts ? iso(r.ts) : 'date unknown'}`)
  const checks = Object.entries(i.fixChecks || {}).filter(([, v]) => v && v.why !== 'unread' && v.why !== 'launcher')
  out.push(checks.length ? 'Fix checks:' : 'Fix checks: not run')
  for (const [id, v] of checks) out.push(`  ${id}: ${v.state} (${v.why}${v.vars && Object.keys(v.vars).length ? ' ' + short(v.vars, 80) : ''})`)
  out.push((i.frozen || []).length ? 'Frozen programs: ' + i.frozen.map(f => f.name).join(', ') : 'Frozen programs: none')
  return out
}

function changes(i) {
  const list = (i.journal || []).slice(0, MAX_CHANGES)
  if (!list.length) return ['No changes recorded']
  const out = [`Newest first, ${list.length} entries`]
  for (const e of list) {
    const id = e.control || e.tweakId || 'unknown'
    const name = e.tweakId && i.tweakName ? i.tweakName(e.tweakId) : null
    out.push(`${iso(e.ts)} ${e.action} ${id}${name ? ` (${name})` : ''} via ${e.via} [${History.statusOf(e)}]`)
    const values = e.changes || []
    for (const c of values.slice(0, MAX_VALUES)) {
      const d = History.describe(c)
      out.push(d.unresolved ? `    ${short(d.label)}: not tracked` : d.opaque ? `    ${short(d.label)}: file, original saved` : `    ${short(d.label)}: ${short(d.before ?? 'not set', 80)} -> ${short(d.after ?? 'not set', 80)}`)
    }
    if (values.length > MAX_VALUES) out.push(`    ... ${values.length - MAX_VALUES} more values`)
  }
  return out
}

const settings = i => {
  const e = Object.entries(i.settings || {})
  return e.length ? e.map(([k, v]) => `${k} = ${short(v, 160)}`) : ['Not read']
}

function log(i) {
  const out = []
  out.push(...((i.activity || []).length ? i.activity : ['No activity recorded']))
  if ((i.appLog || []).length) out.push('', 'Sign-in and plan messages:', ...i.appLog.slice(-60))
  return out
}

function summaryOf(i) {
  const s = i.system || {}, d = i.diagnostics
  const errors = (i.activity || []).filter(l => / (err|error) /.test(l)).length
  return [
    `Jylli Tool ${i.appVersion} · ${i.account && i.account.premium ? 'Premium' : 'Free'} · ${i.lang === 'fi' ? 'suomi' : 'English'}`,
    `${s.winVer || 'Windows unknown'} · admin: ${yes(s.admin)}`,
    `CPU: ${s.cpu || 'unknown'}`,
    `GPU: ${s.gpu || 'unknown'} · RAM: ${s.ram || 'unknown'}`,
    d ? `Diagnostics: score ${d.score == null ? 'unknown' : d.score}, ${(d.findings || []).length} findings (${iso(d.takenAt).slice(0, 10)})` : 'Diagnostics: not run',
    `Errors in the activity log: ${errors}`,
  ].join('\n')
}

/**
 * input: { appVersion, now, lang, who: { userName, hostName }, system, account: { premium, signedIn }, diagnostics (report | null), fixRuns,
 *          fixChecks, frozen, journal, tweakName(id), settings, activity: [line], appLog: [line] }
 * -> { text, summary, bytes, trimmed, sections: [{ id, lines, bytes }] }
 */
function build(input) {
  const i = input || {}
  // a Wi-Fi name shows up under other labels too (netsh "Profile"), so every name seen after "SSID:" is replaced everywhere
  const seen = [...(i.activity || []), ...(i.appLog || [])].map(l => /\bSSID\s*:\s*(.{2,64}?)\s*$/.exec(String(l))).filter(Boolean).map(m => m[1])
  const who = { ...(i.who || {}), networkNames: [...((i.who && i.who.networkNames) || []), ...seen] }
  const clean = line => redact(String(line).slice(0, MAX_LINE), who)
  const bodies = {
    header: [`Created: ${iso(i.now)}`, `App version: ${i.appVersion}`, `Language: ${i.lang === 'fi' ? 'Finnish' : 'English'}`, 'Left out on purpose: Discord name and id, PC name, Windows user name, IP, MAC and e-mail addresses, sign-in tokens.'],
    system: system(i),
    account: [`Plan: ${i.account && i.account.premium ? 'Premium' : 'Free'}`, `Signed in with Discord: ${yes(i.account && i.account.signedIn)}`],
    health: health(i), changes: changes(i), settings: settings(i), log: log(i),
  }
  for (const id of SECTIONS) bodies[id] = bodies[id].map(clean)
  const render = id => `== ${TITLES[id]} ==\n${bodies[id].join('\n')}\n`
  const total = () => SECTIONS.reduce((n, id) => n + Buffer.byteLength(render(id), 'utf8') + 1, 0)
  let trimmed = false
  // too big: the oldest log lines go first, then the oldest changes
  while (total() > MAX_BYTES && bodies.log.length > 20) { bodies.log.splice(0, Math.ceil(bodies.log.length / 5)); trimmed = true }
  while (total() > MAX_BYTES && bodies.changes.length > 20) { bodies.changes.length = Math.floor(bodies.changes.length * 0.8); trimmed = true }
  let text = SECTIONS.map(render).join('\n')
  if (Buffer.byteLength(text, 'utf8') > MAX_BYTES) { text = Buffer.from(text, 'utf8').subarray(0, MAX_BYTES - 40).toString('utf8').replace(/�+$/, '') + '\n[cut: too long]\n'; trimmed = true }
  return {
    text, trimmed, bytes: Buffer.byteLength(text, 'utf8'), summary: clean(summaryOf(i)).slice(0, 1200),
    sections: SECTIONS.map(id => ({ id, lines: bodies[id].length, bytes: Buffer.byteLength(render(id), 'utf8') })),
  }
}

/** The bot's answer -> { ok, channel } or { ok: false, reason }. reasons: no_ticket | not_signed_in | rate_limited | too_large | banned | offline | failed */
function sendResult(res) {
  if (!res) return { ok: false, reason: 'offline' }
  const { status, json } = res
  if (status === 200 && json && json.ok) return { ok: true, channel: String(json.channelName || '').slice(0, 100) }
  if (status === 404) return { ok: false, reason: json && json.reason === 'no_ticket' ? 'no_ticket' : 'failed' }     // a bot without the route also says 404
  if (status === 401) return { ok: false, reason: 'not_signed_in' }
  if (status === 403) return { ok: false, reason: 'banned' }
  if (status === 413) return { ok: false, reason: 'too_large' }
  if (status === 429) return { ok: false, reason: 'rate_limited' }
  return { ok: false, reason: 'failed' }
}

module.exports = { build, sendResult, SECTIONS, MAX_BYTES }
