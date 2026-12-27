'use strict'
// Setup files that have done their job: driver downloads of a version that is already installed (or older), unpacked installer folders,
// and the copy an app updater keeps of the last installer.
const { DAY, j, lc, find, sum } = require('./common')

/** Windows' driver version '32.0.16.2147' -> NVIDIA's '621.47' as a number; null when it is not that shape. */
function nvidiaVersion(windows) {
  const m = /^\d+\.\d+\.\d*(\d)\.(\d{4})$/.exec(String(windows || '').trim())
  return m ? Number((m[1] + m[2]).replace(/(\d\d)$/, '.$1')) : null
}

async function run({ disk, env, facts, now }) {
  const out = []
  const PD = env.ProgramData || 'C:\\ProgramData', drive = env.SystemDrive || 'C:'
  const installed = nvidiaVersion(facts.nvidiaDriver)

  if (installed) {
    const grd = j(PD, 'NVIDIA Corporation', 'NVIDIA App', 'UpdateFramework', 'ota-artifacts', 'grd')
    const done = [], seen = new Set()
    for (const c of (await disk.children(grd, 100)).items.filter(c => c.dir && lc(c.name) !== 'post-processing')) {
      const files = (await disk.children(c.path, 100)).items
      const versions = files.map(f => /^(\d{3}\.\d\d)-desktop/i.exec(f.name)).filter(Boolean).map(m => Number(m[1]))
      if (!versions.length || versions.some(v => v > installed)) continue
      done.push(c); seen.add(lc(c.name))
    }
    for (const c of (await disk.children(j(grd, 'post-processing'), 100)).items) if (c.dir && seen.has(lc(c.name))) done.push(c)
    if (done.length) out.push(find('installers', 'nvidia-app', { name: 'NVIDIA', detail: { what: 'driver-download', version: facts.nvidiaVersionText || String(installed) }, bytes: sum(done, 'bytes'), files: sum(done, 'files'), paths: done.map(c => c.path), preselected: true }))
  }

  // Folders installers unpack into and leave behind
  for (const [key, dir] of [['nvidia-unpacked', j(drive + '\\', 'NVIDIA')], ['amd-unpacked', j(drive + '\\', 'AMD')]]) {
    const s = (await disk.size([dir]))[0]
    if (s && s.bytes > 1048576 && now - s.newest > 30 * DAY) out.push(find('installers', key, { name: key === 'amd-unpacked' ? 'AMD' : 'NVIDIA', detail: { what: 'unpacked' }, bytes: s.bytes, files: s.files, paths: [dir], preselected: true }))
  }

  if (env.LOCALAPPDATA) {
    for (const c of (await disk.children(env.LOCALAPPDATA, 2000)).items) {
      if (!c.dir || !/-updater$/i.test(c.name) || c.bytes < 1048576 || now - c.newest < 7 * DAY) continue
      const files = (await disk.children(c.path, 50)).items.filter(f => !f.dir && /\.(exe|7z|zip|msi|nupkg|blockmap)$/i.test(f.name))
      const pending = (await disk.children(j(c.path, 'pending'), 50)).items.filter(f => !f.dir && /\.(exe|7z|zip|msi|nupkg)$/i.test(f.name) && now - f.newest > 14 * DAY)
      const all = [...files, ...pending]
      if (all.length) out.push(find('installers', 'updater:' + lc(c.name), { name: c.name.replace(/-updater$/i, ''), detail: { what: 'updater' }, bytes: sum(all, 'bytes'), files: all.length, paths: all.map(f => f.path), preselected: true }))
    }
  }
  return out
}

module.exports = { run, nvidiaVersion }
