'use strict'
// Cleanup on a made-up gaming PC: the REAL model builder on synthetic scan and finder numbers. ?cl=clean shows an already clean PC,
// ?cl=fail a scan that fails, ?cl=held starts with things kept for restore.
const G = 1073741824, M = 1048576, DAY = 86400000
const APP = 'C:\\Users\\Pete\\AppData\\Local'
const s = (bytes, extra) => ({ present: bytes > 0, bytes, files: Math.round(bytes / 400000) + 1, ...extra })
const find = (finder, key, name, bytes, extra) => ({ id: 'find-' + finder, finder, key: finder + ':' + key, name, detail: {}, bytes, files: 40, paths: [APP + '\\' + name], handling: 'delete', lane: 'safe', preselected: true, flags: [], ...extra })

function finds(premium) {
  const list = [
    find('installers', 'nvidia-app', 'NVIDIA', 4.1 * G, { detail: { what: 'driver-download', version: '621.47' }, paths: ['C:\\ProgramData\\NVIDIA Corporation\\NVIDIA App\\UpdateFramework\\ota-artifacts\\grd'] }),
    find('drivers', 'oem24.inf', 'NVIDIA', 2.9 * G, { handling: 'driver', detail: { className: 'Display', version: '32.0.16.2101', newer: '32.0.16.2147', inf: 'oem24.inf' } }),
    find('drivers', 'oem35.inf', 'NVIDIA', 2.87 * G, { handling: 'driver', detail: { className: 'Display', version: '32.0.16.2124', newer: '32.0.16.2147', inf: 'oem35.inf' } }),
    find('temp', 'stale', '', 7.6 * G, { handling: 'hold', detail: { n: 46, days: 7 } }),
    find('versions', 'roblox', 'Roblox', 749 * M, { handling: 'hold', detail: { n: 2 } }),
    ...[['Helium', 842], ['Electron', 211], ['Code', 198], ['Rockstar Games', 196], ['ModsHub', 141], ['Riot Client', 107], ['Discord', 62], ['obsidian', 9]].map(([n, mb]) => find('appcaches', n.toLowerCase(), n, mb * M)),
    ...[['obsidian', 323], ['antigravity', 159], ['atk-hub', 134]].map(([n, mb]) => find('installers', 'updater:' + n, n, mb * M, { detail: { what: 'updater' } })),
    find('installers', 'amd-unpacked', 'AMD', 122 * M, { detail: { what: 'unpacked' }, paths: ['C:\\AMD'] }),
  ]
  if (premium) {
    list.push(find('leftovers', 'superlauncher', 'SuperLauncher', 1.3 * G, { handling: 'hold', lane: 'review', flags: ['saves'], preselected: false }),
      find('leftovers', 'oldoverlay', 'OldOverlay', 410 * M, { handling: 'hold', lane: 'review' }),
      find('games', 'steam:393380', 'Squad', 71 * G, { handling: 'external', lane: 'review', preselected: false, detail: { appid: '393380', played: Date.now() - 210 * DAY, idleDays: 210 } }))
  }
  return list.sort((a, b) => b.bytes - a.bytes)
}

let cleaned = null   // what the last run took, left out of the one scan that follows it

function scan(ctx, premium) {
  const took = cleaned || new Set(); cleaned = null
  const rc = require('../../lib/cleanup/receipt')
  if (ctx.cl === 'fail') return { ok: false, error: 'preview' }
  const clean = ctx.cl === 'clean'
  const scans = clean ? { 'clean-temp': s(0), 'clean-recycle': s(0) } : {
    'clean-temp': s(1.4 * G, { personalFiles: 3, recentBytes: 410 * M, roots: [{ path: APP + '\\Temp', bytes: 1.0 * G }, { path: 'C:\\Windows\\Temp', bytes: 0.4 * G }] }),
    'clean-wu': s(820 * M), 'clean-errorlogs': s(310 * M), 'clean-thumbnails': s(96 * M), 'clean-fontcache': s(22 * M), 'clean-deliveryopt': s(540 * M),
    'clean-browsers': s(2.6 * G, { roots: [{ path: APP + '\\Google\\Chrome\\User Data\\Default\\Cache', bytes: 1.7 * G }, { path: APP + '\\Microsoft\\Edge\\User Data\\Default\\Cache', bytes: 0.9 * G }] }),
    'clean-discord': s(354 * M), 'clean-spotify': s(1.9 * G), 'clean-steam': s(180 * M), 'clean-steam-shaders': s(2.2 * G), 'clean-msstore': s(0), 'clean-roblox': s(0),
    'clean-nvidia': s(1.4 * G), 'fivem-clear-cache': s(7.6 * G), 'clean-winsxs': { present: true, unknown: true, bytes: 0 }, 'clean-eventlogs': s(148 * M),
    'clean-recycle': s(3.8 * G), 'clean-old-windows': s(21.4 * G), 'clean-browser-history': s(64 * M), 'clean-vs-temp': { present: true, bytes: 0, unreadable: 2 },
  }
  for (const id of took) if (scans[id]) scans[id] = s(0)
  const model = rc.buildModel(scans, { running: new Set(['discord.exe', 'chrome.exe']), has: { nvidia: true, amd: false, fivem: true }, finds: clean ? [] : finds(premium).filter(f => !took.has(f.key)), rates: { 'clean-browsers': 220 * M, 'clean-discord': 40 * M, 'clean-steam-shaders': 12 * M } })
  model.ts = Date.now(); model.disk = { totalBytes: 937 * G, usedBytes: 705 * G, freeBytes: 232 * G }
  return { ok: true, model }
}

function run(req) {
  cleaned = new Set([...((req && req.ids) || []), ...((req && req.finds) || [])])
  const rc = require('../../lib/cleanup/receipt')
  const byKey = new Map(finds(true).map(f => [f.key, f]))
  const none = { inUse: 0, access: 0, tooNew: 0, personal: 0 }
  const rows = [
    ...((req && req.ids) || []).map((id, i) => ({ id, freed: (1.6 / (i + 1)) * G, files: 300, skipped: i === 0 ? { inUse: 2, access: 0, tooNew: 9, personal: 3 } : none, skippedBytes: 0 })),
    ...((req && req.finds) || []).map(k => byKey.get(k)).filter(Boolean).map(f => ({ id: f.id, finder: f.finder, key: f.key, name: f.name, freed: f.handling === 'delete' ? f.bytes : 0, heldBytes: f.handling === 'delete' ? 0 : f.bytes, batch: f.handling === 'delete' ? null : 'b1', skipped: none, skippedBytes: 0 })),
  ]
  return { ok: true, receipt: rc.buildReceipt(rows, { startedAt: Date.now() - 6400, endedAt: Date.now(), disk: { before: 232 * G, after: 244 * G } }) }
}

const holds = ctx => (ctx.cl === 'held' ? [
  { id: 'a', ts: Date.now() - 2 * DAY, expires: Date.now() + 12 * DAY, kind: 'temp', label: '', bytes: 7.6 * G, files: 900, paths: [] },
  { id: 'b', ts: Date.now() - 9 * DAY, expires: Date.now() + 5 * DAY, kind: 'driver', label: '', bytes: 5.8 * G, files: 300, paths: [] },
] : [])

const file = (path, bytes, days, trash) => ({ path, name: path.slice(path.lastIndexOf('\\') + 1), dir: false, bytes, files: 1, time: Date.now() - days * DAY, trash })
function map(dir) {
  const at = dir.replace(/\\$/, '') + '\\'
  const d = (name, gb, kind) => ({ name, path: at + name, dir: true, bytes: gb * G, files: 100, kind, trash: false })
  const items = dir.length <= 3 ? [d('Games', 262, 'games'), d('Users', 208, 'media'), d('Program Files', 76, 'apps'), d('Windows', 58, 'system'), d('Program Files (x86)', 41, 'apps'), d('ProgramData', 24, 'system'), d('Projektit', 9, 'files'), d('$Recycle.Bin', 3.8, 'system'),
    { ...file('C:\\pagefile.sys', 12 * G, 0, false), kind: 'system' }, { ...file('C:\\hiberfil.sys', 13.1 * G, 0, false), kind: 'system' }, { ...file('C:\\swapfile.sys', 0.25 * G, 0, false), kind: 'system' }]
    : [d('cache', 41, 'files'), d('data', 22, 'files'), { ...file(at + 'archive.pak', 9 * G, 40, true), kind: 'files' }]
  return { ok: true, path: dir, bytes: items.reduce((a, i) => a + i.bytes, 0) + 4 * G, files: 824568, unreadable: 82, items }
}
const BIG = () => [
  file('C:\\Users\\Pete\\Videos\\raw-2025-02.mkv', 14.2 * G, 420, true), file('C:\\hiberfil.sys', 13.1 * G, 0, false), file('C:\\Users\\Pete\\Documents\\vm\\ubuntu.vhdx', 11.4 * G, 160, true),
  file('C:\\Users\\Pete\\Downloads\\Windows11_23H2.iso', 6.1 * G, 210, true), file('C:\\Games\\Squad\\SquadGame\\Content\\Paks\\pakchunk0.pak', 4.8 * G, 200, false)]
let dupes = () => [
  { bytes: 2.1 * G, waste: 2.1 * G, paths: ['C:\\Users\\Pete\\Videos\\clip-final.mp4', 'C:\\Users\\Pete\\Downloads\\clip-final (1).mp4'] },
  { bytes: 410 * M, waste: 820 * M, paths: ['C:\\Users\\Pete\\Documents\\mods\\pack.rpf', 'C:\\Users\\Pete\\Downloads\\pack.rpf', 'C:\\Users\\Pete\\Desktop\\old\\pack.rpf'] }]

let rule = { mode: 'threshold', thresholdBytes: 5 * G, freeBytes: 20 * G, take: ['caches', 'installers'], lastRunTs: Date.now() - 3 * DAY }

function respond(name, args, ctx, premium) {
  switch (name) {
    case 'cleanup2AutopilotGet': return { ok: true, rule: premium ? rule : { ...rule, mode: 'off' }, admin: false, waiting: 'active', last: { ts: rule.lastRunTs, freedBytes: 6.4 * G, heldBytes: 0 }, scannedTs: Date.now() - DAY,
      amounts: { caches: 6.2 * G, installers: 4.8 * G, temp: 7.6 * G, versions: 749 * M, leftovers: 410 * M, drivers: 5.8 * G },
      growth: ctx.cl === 'clean' ? [] : [{ path: 'C:\\Users\\Pete\\AppData\\Local\\FiveM', bytes: 22 * G, grew: 6.3 * G, days: 4 }, { path: 'C:\\Users\\Pete\\AppData\\Roaming\\obsidian', bytes: 3 * G, grew: 1.4 * G, days: 4 }] }
    case 'cleanup2AutopilotSet': rule = { ...rule, ...args[0] }; return { ok: true, rule }
    case 'cleanup2Drives': return { ok: true, system: 'C:\\', drives: [{ root: 'C:\\', totalBytes: 937 * G, freeBytes: 232 * G }, { root: 'D:\\', totalBytes: 1863 * G, freeBytes: 640 * G }] }
    case 'cleanup2Map': return map(args[0])
    case 'cleanup2Largest': return { ok: true, items: BIG().filter(f => !args[1] || Date.now() - f.time > 180 * DAY) }
    case 'cleanup2Search': return { ok: true, items: BIG().filter(f => f.name.toLowerCase().includes(String(args[1]).toLowerCase())) }
    case 'cleanup2Dupes': return { ok: true, groups: dupes(), partial: false }
    case 'cleanup2DupesRemove': return { ok: true, removed: args[0], freed: 2.1 * G, refused: [] }
    case 'cleanup2Trash': return { ok: true, removed: args[0], freed: 14.2 * G, failed: [] }
    case 'cleanup2Games': return { ok: true, steam: true, games: finds(true).filter(f => f.finder === 'games').map(f => ({ key: f.key, name: f.name, bytes: f.bytes, played: f.detail.played, idleDays: f.detail.idleDays })) }
    case 'cleanup2Leftovers': return { ok: true, items: finds(true).filter(f => f.finder === 'leftovers').map(f => ({ key: f.key, name: f.name, bytes: f.bytes, saves: f.flags.includes('saves') })) }
    case 'cleanup2Scan': return scan(ctx, premium)
    case 'cleanup2Run': return run(args[0])
    case 'cleanup2Holds': return { ok: true, holds: holds(ctx) }
    case 'cleanup2NeverList': return { ok: true, paths: ctx.cl === 'held' ? ['C:\\Users\\Pete\\AppData\\Local\\Temp\\claude'] : [] }
    case 'cleanup2Inside': return { ok: true, paths: [APP + '\\Temp\\job-4f2a', APP + '\\Temp\\installer-cache\\unpacked'], more: 9, files: [{ path: APP + '\\Temp\\job-4f2a\\capture.png', name: 'capture.png', bytes: 214 * M }, { path: APP + '\\Temp\\job-4f2a\\model.bin', name: 'model.bin', bytes: 188 * M }] }
    default: return { ok: true, freed: 2 * G }
  }
}

module.exports = { respond, NAMES: ['cleanup2Scan', 'cleanup2Run', 'cleanup2Holds', 'cleanup2NeverList', 'cleanup2Inside', 'cleanup2Open', 'cleanup2Never', 'cleanup2NeverRemove', 'cleanup2Restore', 'cleanup2Purge', 'cleanup2Close', 'cleanup2UninstallGame', 'cleanup2Drives', 'cleanup2Map', 'cleanup2Largest', 'cleanup2Search', 'cleanup2Dupes', 'cleanup2DupesRemove', 'cleanup2Stop', 'cleanup2Trash', 'cleanup2Reveal', 'cleanup2Games', 'cleanup2Leftovers', 'cleanup2AutopilotGet', 'cleanup2AutopilotSet'] }
