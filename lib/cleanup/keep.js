'use strict'
// Keep clean: when a cleanup may run by itself, what it may take, and which folder grew. Pure; main.js does the reading and the running.
const DAY = 86400000
const G = 1073741824
const MODES = ['off', 'weekly', 'threshold', 'free']
// What the user can hand over. `on` is the default: things that are built again by themselves. The rest need a tick.
const CATEGORIES = [
  { id: 'caches', on: true }, { id: 'installers', on: true },
  { id: 'temp', on: false }, { id: 'versions', on: false }, { id: 'leftovers', on: false },
  { id: 'drivers', on: false, needsAdmin: true },
]
const IDLE_SECONDS = 5 * 60

const clamp = (v, min, max, fallback) => Math.max(min, Math.min(max, Number(v) || fallback))

/** Stored rule (old or new shape) with a change laid over it. A rule from before this version keeps its mode and its limit. */
function normalize(stored, change) {
  const r = { mode: 'off', thresholdBytes: 2 * G, freeBytes: 20 * G, take: CATEGORIES.filter(c => c.on).map(c => c.id), lastRunTs: 0, lastCheckedTs: 0, ...stored, ...change }
  return {
    mode: MODES.includes(r.mode) ? r.mode : 'off',
    thresholdBytes: clamp(r.thresholdBytes, 256 * 1048576, 100 * G, 2 * G),
    freeBytes: clamp(r.freeBytes, 1 * G, 500 * G, 20 * G),
    take: CATEGORIES.map(c => c.id).filter(id => (Array.isArray(r.take) ? r.take : []).includes(id)),
    lastRunTs: Number(r.lastRunTs) || 0,
    lastCheckedTs: Number(r.lastCheckedTs) || 0,
  }
}

/** Why nothing may run right now, or null. */
function blocked({ premium, gameOn, onBattery, idleSeconds }) {
  if (!premium) return 'premium'
  if (gameOn) return 'game'
  if (onBattery) return 'battery'
  if (!(idleSeconds >= IDLE_SECONDS)) return 'active'
  return null
}

/** Is it worth reading the drive at all? Reading costs a few seconds of disk work, so the size rules look at most every six hours. */
function worthChecking(rule, { now, freeBytes }) {
  if (rule.mode === 'weekly') return !rule.lastRunTs || now - rule.lastRunTs >= 7 * DAY
  if (rule.mode === 'threshold') return now - rule.lastCheckedTs >= DAY / 4 && now - rule.lastRunTs >= DAY
  if (rule.mode === 'free') return freeBytes != null && freeBytes < rule.freeBytes && now - rule.lastRunTs >= DAY
  return false
}

/** Which category a finder's find belongs to; null = never cleaned by itself. */
function categoryOf(find) {
  if (find.finder === 'appcaches') return 'caches'
  if (find.finder === 'installers') return 'installers'
  if (find.finder === 'temp') return 'temp'
  if (find.finder === 'versions') return 'versions'
  if (find.finder === 'leftovers') return (find.flags || []).includes('saves') ? null : 'leftovers'
  if (find.finder === 'drivers') return 'drivers'
  return null   // games are uninstalled by their store, and only by the user
}

/**
 * What this rule may take from a scan. `targets` = lib/cleanup/targets (its lanes are the authority: only the safe lane runs unasked,
 * never anything that restarts Explorer or a service, never a place whose program is open).
 */
function plan(model, rule, { targets, admin }) {
  const take = new Set(rule.take)
  const ids = !take.has('caches') ? [] : model.items.filter(i => {
    const t = targets.get(i.id)
    return t && i.lane === 'safe' && i.bytes > 0 && !i.lockedBy.length && !t.needsExplorerRestart && !t.needsService
  })
  const finds = (model.finds || []).filter(f => {
    const cat = categoryOf(f)
    return cat && take.has(cat) && f.bytes > 0 && (cat !== 'drivers' || admin) && !(f.lockedBy || []).length
  })
  return { ids: ids.map(i => i.id), finds: finds.map(f => f.key), bytes: ids.reduce((a, i) => a + i.bytes, 0) + finds.reduce((a, f) => a + f.bytes, 0) }
}

/** Is the rule met now that the sizes are known? */
function due(rule, { now, bytes, freeBytes }) {
  if (!bytes) return false
  if (rule.mode === 'weekly') return !rule.lastRunTs || now - rule.lastRunTs >= 7 * DAY
  if (rule.mode === 'threshold') return bytes >= rule.thresholdBytes
  if (rule.mode === 'free') return freeBytes != null && freeBytes < rule.freeBytes
  return false
}

/**
 * Folders that grew a lot, from saved snapshots ({ ts, folders: { path: bytes } }, newest first): the newest against the oldest one of the
 * last two weeks that is at least a day older. -> [{ path, grew, bytes, days }] largest growth first.
 */
function growth(snapshots, { min = G, max = 6 } = {}) {
  const withFolders = (snapshots || []).filter(s => s && s.folders && s.ts)
  const now = withFolders[0]
  if (!now) return []
  const before = withFolders.filter(s => now.ts - s.ts >= DAY && now.ts - s.ts <= 14 * DAY).pop()
  if (!before) return []
  return Object.entries(now.folders)
    .map(([path, bytes]) => ({ path, bytes, grew: bytes - (before.folders[path] || 0), days: Math.max(1, Math.round((now.ts - before.ts) / DAY)) }))
    .filter(x => x.grew >= min)
    .sort((a, b) => b.grew - a.grew).slice(0, max)
}

module.exports = { MODES, CATEGORIES, IDLE_SECONDS, normalize, blocked, worthChecking, categoryOf, plan, due, growth }
