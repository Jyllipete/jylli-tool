// History answers for the browser preview: a synthetic change journal with every kind of source, plus the older log with ISO timestamps
// (the shape main.js really writes). State comes from ?hs= on /app:  full | empty | fail | undofail
const H = require('../../js/history/pure')

const now = Date.now(), MIN = 60000, DAY = 86400000
const reg = (name, before, after, key = 'HKCU\\Software\\Microsoft\\GameBar') => ({ kind: 'reg', key, name, before: before == null ? { exists: false } : { exists: true, value: before }, after: { exists: true, value: after } })
const e = (id, session, batch, ago, extra) => ({ v: 1, id, sessionId: session, batchId: batch, ts: now - ago, tweakId: null, control: null, action: 'apply', via: 'manual', fidelity: 'exact', changes: [reg('Value', 1, 0)], result: 'ok', ...extra })
const entries = [
  e('a1', 's1', 'b1', 4 * MIN, { tweakId: 'game-dvr', changes: [reg('GameDVR_Enabled', 1, 0), reg('AppCaptureEnabled', 1, 0)] }),
  e('a2', 's1', 'b1', 5 * MIN, { tweakId: 'mmcss', fidelity: 'partial', changes: [reg('SystemResponsiveness', 20, 10), { kind: 'unresolved', cmd: 'netsh int tcp set global autotuninglevel=normal' }] }),
  e('a3', 's1', 'b2', 22 * MIN, { control: 'startup:run-hkcu:spotify', changes: [reg('Spotify', null, '030000', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run')] }),
  e('a4', 's1', 'b3', 40 * MIN, { control: 'apps:edge-background', changes: [reg('BackgroundModeEnabled', null, 0)] }),
  e('a5', 's1', null, 55 * MIN, { control: 'power2:plan', changes: [{ kind: 'powercfg-active', before: { exists: true, value: 'balanced' }, after: { exists: true, value: 'ultimate' } }] }),
  e('a6', 's1', null, 70 * MIN, { control: 'cpumem:priority:cs2.exe', fidelity: 'intent', changes: [] }),
  e('u1', 's2', 'ub1', 26 * 3600000, { control: 'devices:kbd-repeat', via: 'undo', action: 'restore', undoes: 'a7', changes: [], fidelity: 'intent' }),
  e('a7', 's2', 'b4', 27 * 3600000, { control: 'devices:kbd-repeat', undoneBy: 'ub1', changes: [reg('KeyboardDelay', '1', '0', 'HKCU\\Control Panel\\Keyboard')] }),
  e('a8', 's2', 'b5', 28 * 3600000, { control: 'fivem2:gfx', changes: [{ kind: 'fivem-file', path: 'C:\\Users\\Player\\AppData\\Roaming\\CitizenFX\\gta5_settings.xml', before: { exists: true, value: null }, after: { exists: true, value: null } }] }),
  e('a9', 's2', 'b6', 30 * 3600000, { tweakId: 'tcp-stack', via: 'auto-opti', undoneBy: 'system-restore:41' }),
  e('a10', 's3', 'b7', 6 * DAY, { control: 'compete:power', via: 'game-watcher', undoneBy: 'compete-left' }),
  e('a11', 's3', 'b8', 6 * DAY + MIN, { control: 'gamecfg:cs2', changes: [reg('fps_max', '300', '0', 'video.cfg')] }),
]
for (let i = 0; i < 130; i++) entries.push(e('x' + i, 's4', 'bx', 12 * DAY + i * MIN, { tweakId: i % 2 ? 'mmcss' : 'game-dvr', via: 'auto-opti', undoneBy: i > 3 ? 'old' : undefined }))

const legacy = [
  { id: 'game-dvr', action: 'apply', ts: new Date(now - 4 * MIN).toISOString() }, { id: 'mmcss', action: 'apply', ts: new Date(now - 5 * MIN).toISOString() },
  { id: 'tcp-stack', action: 'restore', ts: new Date(now - DAY).toISOString() }, { id: 'fix-winsock', action: 'apply', ts: new Date(now - 2 * DAY).toISOString() },
]
let cleared = false
const undone = new Set()

function respond(name, args, ctx) {
  const state = ctx.hs || 'full'
  switch (name) {
    case 'journalList': {
      if (state === 'fail') return Promise.reject(new Error('read failed'))
      if (state === 'empty') return []
      return entries.map(x => (undone.has(x.id) ? { ...x, undoneBy: 'preview' } : x))
    }
    case 'journalUndo': {
      const t = (args[0] && args[0].target) || {}
      const hit = entries.filter(x => H.canUndo({ ...x, undoneBy: undone.has(x.id) ? 'p' : x.undoneBy }, new Set()) && (x.id === t.entryId || (t.batchId && x.batchId === t.batchId) || (t.sessionId && x.sessionId === t.sessionId)))
      if (state === 'undofail' && hit.length) return { ok: false, results: [{ entryId: hit[0].id, ok: false, failedAt: 0 }] }
      hit.forEach(x => undone.add(x.id))
      return { ok: true, results: hit.map(x => ({ entryId: x.id, ok: true })) }
    }
    case 'getChangelog': return state === 'empty' || cleared ? [] : legacy
    case 'clearChangelog': cleared = true; return { ok: true }
    case 'history2Export': return { ok: true, count: entries.length, file: 'jylli-tool-history.' + ((args[0] && args[0].format) || 'csv') }
    case 'history2Info': return { changelogFile: 'C:\\Users\\Player\\AppData\\Roaming\\jylli-tool\\jt_changelog.json' }
    default: return undefined
  }
}
module.exports = { respond }
