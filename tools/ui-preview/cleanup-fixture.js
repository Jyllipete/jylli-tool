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

function respond(name, args, ctx, premium) {
  switch (name) {
    case 'cleanup2Scan': return scan(ctx, premium)
    case 'cleanup2Run': return run(args[0])
    case 'cleanup2Holds': return { ok: true, holds: holds(ctx) }
    case 'cleanup2NeverList': return { ok: true, paths: ctx.cl === 'held' ? ['C:\\Users\\Pete\\AppData\\Local\\Temp\\claude'] : [] }
    case 'cleanup2Inside': return { ok: true, paths: [APP + '\\Temp\\job-4f2a', APP + '\\Temp\\installer-cache\\unpacked'], more: 9, files: [{ path: APP + '\\Temp\\job-4f2a\\capture.png', name: 'capture.png', bytes: 214 * M }, { path: APP + '\\Temp\\job-4f2a\\model.bin', name: 'model.bin', bytes: 188 * M }] }
    default: return { ok: true, freed: 2 * G }
  }
}

module.exports = { respond, NAMES: ['cleanup2Scan', 'cleanup2Run', 'cleanup2Holds', 'cleanup2NeverList', 'cleanup2Inside', 'cleanup2Open', 'cleanup2Never', 'cleanup2NeverRemove', 'cleanup2Restore', 'cleanup2Purge', 'cleanup2Close', 'cleanup2UninstallGame'] }
