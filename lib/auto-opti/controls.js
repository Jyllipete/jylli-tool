'use strict'
// Controls: Auto-Optimize steps that take parameters (which monitor, which startup items), so they cannot be plain TWEAKS entries.
// Each control receives { params, profile, rec, runPS, askConfirm, count, now } and returns { status, ... }.
//   rec: the journal recorder's { ps, note } (null for controls that journal nothing, e.g. the junk cleaner).
//   count(name, n): adds to a live counter the UI shows.
const display = require('./display')
const nic = require('./nic')

const psq = s => "'" + String(s).replace(/'/g, "''") + "'"

// ── display-refresh ───────────────────────────────────────────────────────────────────────────────────────
// Two-phase: apply dynamically, ask, persist only on Keep. A black screen or no answer reverts (the timer lives in main).
async function displayRefresh({ params, profile, rec, runPS, askConfirm }) {
  const known = new Map(((profile && profile.displays) || []).map(d => [d.device, d]))
  const results = []
  for (const t of (params && params.targets) || []) {
    const d = known.get(t.device)
    if (!d) { results.push({ device: t.device, status: 'skipped', reason: 'unknown-device' }); continue }
    // Only modes the profile saw this display offer, at its current resolution.
    if (!d.modes.some(m => m.w === t.w && m.h === t.h && m.hz === t.hz) || d.cur.w !== t.w || d.cur.h !== t.h) { results.push({ device: t.device, status: 'skipped', reason: 'mode-not-offered' }); continue }
    const from = d.cur.hz
    const test = await runPS(display.setScript(t.device, t, 'test'), 15000)
    if (!display.setOk(test.out)) { results.push({ device: t.device, status: 'skipped', reason: 'driver-refused' }); continue }
    const dyn = await runPS(display.setScript(t.device, t, 'dynamic'), 15000)
    if (!display.setOk(dyn.out)) { results.push({ device: t.device, status: 'failed', reason: 'apply-failed' }); continue }
    const answer = await askConfirm({ device: t.device, from, to: t.hz })
    if (answer === 'keep') {
      const keep = await runPS(display.setScript(t.device, t, 'persist'), 15000)
      if (display.setOk(keep.out)) {
        if (rec) rec.note({ kind: 'display-mode', device: t.device, w: t.w, h: t.h, before: { exists: true, value: from }, after: { exists: true, value: t.hz } })
        results.push({ device: t.device, status: 'ok', from, to: t.hz })
      } else {
        await runPS(display.setScript(t.device, { w: t.w, h: t.h, hz: from }, 'dynamic'), 15000)
        results.push({ device: t.device, status: 'failed', reason: 'persist-failed' })
      }
    } else {
      await runPS(display.setScript(t.device, { w: t.w, h: t.h, hz: from }, 'dynamic'), 15000)
      results.push({ device: t.device, status: 'reverted', from, to: t.hz })
    }
  }
  const ok = results.filter(r => r.status === 'ok').length
  const status = ok ? 'ok' : results.some(r => r.status === 'reverted') ? 'reverted' : results.some(r => r.status === 'failed') ? 'failed' : 'skipped'
  return { status, results }
}

// ── startup-cleanup ───────────────────────────────────────────────────────────────────────────────────────
// Task Manager's own mechanism: a StartupApproved binary whose first byte is 03 (disabled). Nothing is deleted; Task Manager
// shows the item as Disabled and re-enabling it there works.
const APPROVED = {
  HKCU: 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run',
  HKLM: 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run',
  HKLM32: 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run32',
}
const DISABLED_BYTES = '3,0,0,0,0,0,0,0,0,0,0,0'

async function startupCleanup({ params, profile, rec, count }) {
  const items = (profile && profile.startup && profile.startup.items) || []
  const byName = new Map(items.map(i => [i.name, i]))
  const done = []
  for (const name of (params && params.items) || []) {
    const it = byName.get(name)
    if (!it || !it.enabled || !it.safeToDisable || !APPROVED[it.src]) continue     // only what the scan saw, and only what the classifier allows
    const path = APPROVED[it.src]
    await rec.ps(`New-Item -Path ${psq(path)} -Force -ErrorAction SilentlyContinue | Out-Null\nSet-ItemProperty -Path ${psq(path)} -Name ${psq(name)} -Value ([byte[]](${DISABLED_BYTES})) -Type Binary -Force`)
    done.push(name)
    if (count) count('startupRemoved', 1)
  }
  return { status: done.length ? 'ok' : 'skipped', removed: done }
}

// ── nic-props ──────────────────────────────────────────────────────────────────────────────────────────────
// `params.set` names one of the fixed keyword lists in nic.js; the value written is always 0 (off).
async function nicProps({ params, profile, rec, runPS }) {
  const keywords = nic.SETS[params && params.set]
  const adapter = profile && profile.net && profile.net.primary === 'ethernet' ? profile.net.name : null
  if (!keywords || !adapter) return { status: 'skipped', reason: 'no-adapter', changed: [] }
  const run = rec ? rec.ps : runPS
  const r = await run(nic.script(adapter, keywords, Object.fromEntries(keywords.map(k => [k, '0']))), 30000)
  const rows = nic.parse(r && r.out)
  const changed = rows.filter(x => x.before !== x.after)
  if (rec) for (const c of changed) rec.note({ kind: 'nic-prop', adapter, keyword: c.keyword, before: { exists: true, value: c.before }, after: { exists: true, value: c.after } })
  if (changed.length) return { status: 'ok', changed }
  if (rows.some(x => x.after !== '0')) return { status: 'failed', reason: 'driver-refused', changed }
  return { status: rows.length ? 'already' : 'skipped', changed }
}

// ── junk-clean ────────────────────────────────────────────────────────────────────────────────────────────
// Deleting goes through the one cleanup list (lib/cleanup/targets.js) and its walker: it never follows a link or junction, keeps
// files that look like the user's own and skips shader caches.
const JUNK_TARGETS = ['clean-temp', 'clean-wu']

async function junkClean({ profile, env, count, now }) {
  const cleanup = require('../cleanup')
  const pending = !!(profile && profile.storage && profile.storage.wuRebootPending)
  let total = 0
  for (const id of JUNK_TARGETS) {
    const target = cleanup.targets.get(id)
    if (!target || (target.skipWhenWuPending && pending)) continue
    const r = await cleanup.walk.cleanTarget(target, env || process.env, now ? { now: now() } : {})
    total += r.freed
    if (count && r.freed) count('bytesReclaimed', r.freed)
  }
  return { status: total > 0 ? 'ok' : 'skipped', bytes: total }
}

// ── fivem-settings (Premium) ──────────────────────────────────────────────────────────────────────────────
// Lowers graphics values that sit above the recommended ones in gta5_settings.xml through the existing writer (which validates, and
// writes atomically). Only values that differ are written, and a backup of our own is journaled so Undo puts the file back.
// Without `params.quality` only the two settings nobody would miss are touched (they cost response time, not picture quality).
const FIVEM_INVISIBLE = ['MotionBlurStrength', 'DoF']
async function fivemSettings({ rec, fivem, params }) {
  if (!fivem) return { status: 'skipped', reason: 'unavailable' }
  const cur = await fivem.read()
  if (!cur || !cur.ok) return { status: 'skipped', reason: 'no-settings-file' }
  const { recommend, isLower } = require('./fivem-rec')
  const want = recommend(await fivem.vramMB())
  const changes = {}
  // Only keys the file really has, and only changes that make the game cheaper: Auto-Optimize never raises a graphics setting.
  for (const [k, v] of Object.entries(want)) if ((!params || params.quality !== false || FIVEM_INVISIBLE.includes(k)) && cur.vals[k] != null && isLower(k, cur.vals[k], v)) changes[k] = v
  if (!Object.keys(changes).length) return { status: 'skipped', reason: 'already-recommended' }
  // Our own copy under a new name each time: the writer's .bak is overwritten by the next write.
  let bak
  try { bak = fivem.backup() } catch { return { status: 'failed', reason: 'backup-failed' } }
  const w = await fivem.write(changes)
  if (!w || !w.ok) return { status: 'failed', reason: String((w && w.reason) || 'write-failed').slice(0, 200) }
  if (rec) rec.note({ kind: 'fivem-gfx-file', file: cur.path, backup: bak.file, sha: bak.sha, before: { exists: true, value: bak.sha }, after: { exists: true, value: fivem.hash() } })
  return { status: 'ok', changed: Object.entries(changes).map(([k, v]) => ({ key: k, from: cur.vals[k], to: v })) }
}

// ── game-fit ──────────────────────────────────────────────────────────────────────────────────────────────
// The game settings service validates every key and value, refuses while the game runs, keeps a backup and journals the write.
async function gameFit({ params, gameconfig }) {
  if (!gameconfig) return { status: 'skipped', reason: 'unavailable', changed: [] }
  const changed = [], errors = []
  for (const g of ((params && params.games) || []).slice(0, 10)) {
    const r = await gameconfig.apply(String(g.id), g.changes, {})
    if (r && r.ok) for (const c of r.changed || []) changed.push({ ...c, game: g.id })
    else errors.push(`${g.id}: ${(r && r.error) || 'failed'}`)
  }
  if (errors.length) return { status: changed.length ? 'partial' : 'failed', reason: errors.join('; '), changed }
  return { status: changed.length ? 'ok' : 'already', changed }
}

// ── gpu-power ─────────────────────────────────────────────────────────────
// The power-limit service validates the value against the card's own limits, reads it back and runs the thermal guard.
async function gpuPower({ params, powerLimit, rec }) {
  if (!powerLimit) return { status: 'skipped', reason: 'unavailable', changed: [] }
  const r = await powerLimit.set({ watts: params && params.watts, confirmAboveDefault: true, via: 'auto-opti', record: rec ? e => { e.changes.forEach(c => rec.note(c)); return null } : undefined })
  if (!r || !r.ok) return { status: 'failed', reason: String((r && r.reason) || 'write-failed'), changed: [] }
  return { status: r.before === r.after ? 'already' : 'ok', changed: r.before === r.after ? [] : [{ key: 'powerLimit', from: r.before, to: r.after }] }
}

const CONTROLS = { 'gpu-power': gpuPower, 'display-refresh': displayRefresh, 'startup-cleanup': startupCleanup, 'junk-clean': junkClean, 'fivem-settings': fivemSettings, 'nic-props': nicProps, 'game-fit': gameFit }
/** Controls that write through the journal recorder (the others change nothing the journal could undo). */
const JOURNALED = new Set(['gpu-power', 'display-refresh', 'startup-cleanup', 'fivem-settings', 'nic-props'])

module.exports = { gpuPower, nicProps, fivemSettings, CONTROLS, JOURNALED, displayRefresh, startupCleanup, junkClean, JUNK_TARGETS, APPROVED, DISABLED_BYTES }
