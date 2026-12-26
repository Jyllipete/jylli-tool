'use strict'
// System > History: pure rules over change-journal entries. UMD (the page loads it, main uses it for the export). Unit-tested (test/history-pure.test.js).
// sourceOf / nameOf are the ONLY place that turns a journal control or tweak id into the tab it came from and a readable name.
;(function (root) {
  const SOURCES = ['tweaks', 'startup', 'apps', 'debloat', 'games', 'hardware', 'fivem', 'repairs', 'auto', 'look']
  const SOURCE_ICON = { tweaks: 'sliders', startup: 'power-off', apps: 'table-cells-large', debloat: 'broom', games: 'gamepad', hardware: 'microchip', fivem: 'server', repairs: 'screwdriver-wrench', auto: 'wand-magic-sparkles', look: 'wand-sparkles' }
  const VIAS = ['manual', 'stage', 'auto-opti', 'spw', 'ai', 'game-watcher', 'scheduler', 'safety-revert', 'undo']
  const PREFIX = {
    startup: 'startup', apps: 'apps', 'app-optimizer': 'apps', debloat: 'debloat', games: 'games', 'game-tweak': 'games', gamecfg: 'games', compete: 'games', pulse: 'games',
    'pulse-fix-mouse': 'games', power2: 'hardware', gpu2: 'hardware', 'gpu-power-limit': 'hardware', cpumem: 'hardware', devices: 'hardware', fivem2: 'fivem', diag: 'repairs', 'auto-opti': 'auto', look: 'look',
  }
  const PAGE = 100

  /** entries (newest first) -> [{ sessionId, ts, batches: [{ batchId, key, ts, via, entries[] }] }] in display order. */
  function group(entries) {
    const sessions = new Map()
    for (const e of entries) {
      const sid = e.sessionId || 'unknown'
      if (!sessions.has(sid)) sessions.set(sid, { sessionId: sid, ts: e.ts, batches: new Map() })
      const s = sessions.get(sid)
      const bid = e.batchId || 'single:' + e.id
      if (!s.batches.has(bid)) s.batches.set(bid, { batchId: e.batchId || null, key: bid, ts: e.ts, via: e.via, entries: [] })
      s.batches.get(bid).entries.push(e)
      s.ts = Math.max(s.ts, e.ts)
    }
    return [...sessions.values()].map(s => ({ ...s, batches: [...s.batches.values()] }))
  }

  const val = s => (!s || !s.exists ? null : Array.isArray(s.value) ? s.value.join(',') : String(s.value))

  /** One change as { label, before, after } strings; null means "did not exist". */
  function describe(c) {
    switch (c.kind) {
      case 'reg': return { label: `${(c.path || c.key || '').replace(/^Microsoft\.PowerShell\.Core\\Registry::/, '')}\\${c.name || '(default)'}`, before: val(c.before), after: val(c.after) }
      case 'service': return { label: `service ${c.name}`, before: val(c.before), after: val(c.after) }
      case 'task': return { label: `scheduled task ${c.path || ''}${c.name}`, before: val(c.before), after: val(c.after) }
      case 'bcd': return { label: `bcdedit ${c.name}`, before: val(c.before), after: val(c.after) }
      case 'powercfg': return { label: `power ${c.setting}${c.ac ? ' (AC)' : ' (DC)'}`, before: val(c.before), after: val(c.after) }
      case 'powercfg-active': return { label: 'active power plan', before: val(c.before), after: val(c.after) }
      case 'gpu-power-limit': return { label: 'GPU power limit', before: c.before && c.before.watts != null ? c.before.watts + ' W' : null, after: c.after && c.after.watts != null ? c.after.watts + ' W' : null }
      case 'unresolved': return { label: c.cmd || c.kind, before: null, after: null, unresolved: true }
      default: {
        // Files and other kinds with their own handler: show what was recorded, and the values when they are simple.
        const label = c.path || c.file || c.name || c.cmd || c.kind
        const simple = s => (s && s.exists !== false && ['string', 'number'].includes(typeof s.value) && String(s.value).length <= 120 ? String(s.value) : null)
        const before = simple(c.before), after = simple(c.after)
        return before == null && after == null ? { label, before: null, after: null, opaque: true } : { label, before, after }
      }
    }
  }

  const realChanges = e => (e.changes || []).filter(c => c.kind !== 'unresolved').length

  /** Counts for the fidelity line: how many changes can be undone exactly and how many only fall back to Windows defaults. */
  function fidelitySummary(entry) {
    const exact = realChanges(entry)
    return { fidelity: entry.fidelity, exact, unresolved: (entry.changes || []).length - exact }
  }

  /** active | marker (the record an undo leaves) | undone | rolled (a Windows restore point took it back) | left (kept as the user changed it) | restored */
  function statusOf(e) {
    if (e.via === 'undo') return 'marker'
    if (e.undoneBy) { const by = String(e.undoneBy); return by.startsWith('system-restore:') ? 'rolled' : /-left$/.test(by) ? 'left' : 'undone' }
    return e.action === 'apply' ? 'active' : 'restored'
  }

  /** Undo is offered only when something would really be put back: a recorded change, or the tweak's own Restore (`restorable` = ids that have one). */
  function canUndo(e, restorable) {
    if (statusOf(e) !== 'active') return false
    return realChanges(e) > 0 || !!(e.tweakId && !e.control && restorable && restorable.has(e.tweakId))
  }

  function sourceOf(e) {
    const c = e.control
    if (c) return PREFIX[String(c).split(':')[0]] || 'tweaks'
    const id = String(e.tweakId || '')
    return id.startsWith('fix-') ? 'repairs' : id.startsWith('fivem-') ? 'fivem' : 'tweaks'
  }

  const human = s => { const t = String(s || '').replace(/[-_]+/g, ' ').trim(); return t ? t.charAt(0).toUpperCase() + t.slice(1) : '' }

  /**
   * h: { tweak(id) -> name|null, g(group, key, vars) -> text|null (null when the key does not exist), t(key, vars) -> History's own text }.
   * Never returns an empty string or "undefined".
   */
  function nameOf(e, h) {
    const c = e.control ? String(e.control) : ''
    if (!c) return (e.tweakId && (h.tweak(e.tweakId) || human(e.tweakId))) || h.t('unknownChange')
    const parts = c.split(':'), head = parts[0], rest = parts.slice(1).join(':'), last = parts[parts.length - 1]
    const g = (group, key, vars) => h.g(group, key, vars)
    let out = null
    switch (head) {
      case 'startup': { const named = (e.changes || []).find(x => x.name); out = (named && named.name) || human(last); break }
      case 'apps': out = rest === 'gametime' ? g('apps2', 'seg_gametime') : g('apps2', 'row_' + rest); break
      case 'app-optimizer': case 'game-tweak': case 'auto-opti': out = human(rest); break
      case 'games': { const row = g('games2', 'row_' + last) || human(last); out = parts.length > 2 ? `${row} · ${human(parts[1])}` : row; break }
      case 'debloat': out = parts[1] === 'shell' ? h.t('c_shell') : g('debloat2', 'n_' + rest); break
      case 'fivem2': out = rest === 'ini' ? g('fivem2', 'iniT') : rest === 'gfx' ? g('fivem2', 'seg_graphics') : rest === 'cfg' ? g('fivem2', 'texT') : rest === 'mod' ? g('fivem2', 'seg_mods') : g('fivem2', 'n_' + rest); break
      case 'pulse': { const s = g('pulse2', 'step_' + rest); out = s && 'Pulse: ' + s; break }
      case 'pulse-fix-mouse': out = h.t('c_pulseMouse'); break
      case 'compete': { const s = g('compete', 'o_' + rest), title = g('compete', 'title'); out = s && title && `${title}: ${s}`; break }
      case 'gamecfg': { const n = g('gamecfg', 'n_' + rest), title = g('gamecfg', 'journal'); out = n && title && `${title}: ${n}`; break }
      case 'power2': out = ['plan', 'timeout', 'plan-tidy', 'wake', 'mode'].includes(parts[1]) ? h.t('c_power_' + parts[1]) : null; break
      case 'gpu2': out = { display: h.t('c_display'), card: h.t('c_gpuCard'), driver: h.t('c_gpuDriver'), hags: h.t('c_gpuHags') }[parts[1]] || null; break
      case 'gpu-power-limit': out = h.t('c_gpuLimit'); break
      case 'cpumem': out = parts[1] === 'priority' ? h.t('c_priority', { name: parts.slice(2).join(':') }) : null; break
      case 'devices': out = rest === 'kbd-repeat' ? h.t('c_kbd') : null; break
      case 'look': out = h.t('c_look'); break
      case 'diag': out = h.t('c_diag_' + rest) !== 'c_diag_' + rest ? h.t('c_diag_' + rest) : null; break
      default: out = null
    }
    return out || human(rest || head) || h.t('unknownChange')
  }

  /** The helpers nameOf needs, from the page's globals (History and Replay name changes the same way). */
  function pageHelpers(w) {
    const T = (k, v) => w.tG('hist2', k, v)
    return {
      t: T,
      tweak: id => (typeof w.tName === 'function' && w.tName(id)) || null,
      g: (group, key, vars) => { try { const L = typeof LANG !== 'undefined' ? LANG : w.LANG, has = (L[currentLang] && L[currentLang][group] && key in L[currentLang][group]) || (L.en[group] && key in L.en[group]); return has ? w.tG(group, key, vars) : null } catch (e) { return null } },
    }
  }
  /** A recorded change key ('gpu2:mpo', 'tweak:hpet', lib/games/env.js) as the name History would show. */
  const nameOfKey = (key, h) => nameOf(key.startsWith('tweak:') ? { tweakId: key.slice(6) } : { control: key }, h)

  /** f: { q, source ('all' or a SOURCES id), via ('' or a VIAS id) } */
  function filter(entries, f, name) {
    const words = String((f && f.q) || '').toLowerCase().split(/\s+/).filter(Boolean)
    return (entries || []).filter(e => {
      if (f && f.source && f.source !== 'all' && sourceOf(e) !== f.source) return false
      if (f && f.via && e.via !== f.via) return false
      if (!words.length) return true
      const hay = [name(e), e.tweakId, e.control, ...(e.changes || []).map(c => describe(c).label)].join(' ').toLowerCase()
      return words.every(w => hay.includes(w))
    })
  }

  const sourceCounts = entries => { const out = { all: 0 }; for (const e of entries || []) { out.all++; const s = sourceOf(e); out[s] = (out[s] || 0) + 1 } return out }

  /** Undo markers are bookkeeping, not changes of their own. */
  function stats(entries, restorable, now) {
    const real = (entries || []).filter(e => e.via !== 'undo')
    return {
      total: real.length,
      today: real.filter(e => e.ts > now - 86400000).length,
      undoable: real.filter(e => canUndo(e, restorable)).length,
      undone: real.filter(e => ['undone', 'rolled'].includes(statusOf(e))).length,
      last: real.length ? Math.max(...real.map(e => e.ts)) : null,
    }
  }

  /** Why an undo did not happen: { key, label } from the result of journal-undo. */
  function undoFailure(res, entries) {
    if (!res) return { key: 'uf_noAnswer', label: '' }
    if (res.error === 'nothing_to_undo') return { key: 'uf_nothing', label: '' }
    const bad = (res.results || []).find(r => !r.ok)
    if (!bad) return { key: 'uf_other', label: String(res.error || '') }
    const e = (entries || []).find(x => x.id === bad.entryId)
    const c = e && bad.failedAt != null ? e.changes[bad.failedAt] : null
    if (c) return { key: 'uf_at', label: describe(c).label }
    return { key: bad.error ? 'uf_error' : 'uf_other', label: String(bad.error || '').slice(0, 200) }
  }

  /** The older log stored ISO strings; some builds and fixtures used numbers. -> milliseconds or null. */
  function legacyTs(ts) {
    if (typeof ts === 'number' && Number.isFinite(ts)) return ts
    const n = Date.parse(ts)
    return Number.isFinite(n) ? n : null
  }
  /** The registry snapshot taken around one apply: same tweak, within 5 s of the log line. */
  const diffFor = (diffs, entry) => { const t = legacyTs(entry.ts); return t == null ? null : (diffs || []).find(d => d.id === entry.id && Math.abs(d.ts - t) < 5000) || null }

  const api = { SOURCES, SOURCE_ICON, VIAS, PAGE, group, describe, fidelitySummary, realChanges, statusOf, canUndo, sourceOf, nameOf, nameOfKey, pageHelpers, human, filter, sourceCounts, stats, undoFailure, legacyTs, diffFor }
  root.JylliHistoryPure = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof window !== 'undefined' ? window : globalThis)
