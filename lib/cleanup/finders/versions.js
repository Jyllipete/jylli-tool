'use strict'
// Old program versions that self-updating apps leave next to the current one. The newest and any that is running stay; the rest are moved
// aside (restorable). Only two layouts are recognised: Squirrel's app-<version> folders, and Roblox's version-<hash> folders.
const { j, lc, find, sum, within } = require('./common')

const verKey = name => String(name).replace(/^app-/i, '').split(/[.\-]/).map(n => String(Number(n) || 0).padStart(8, '0')).join('.')

async function run({ disk, env, running }) {
  const out = []
  if (!env.LOCALAPPDATA) return out
  const busy = dir => running.some(exe => within(dir, exe))
  const push = (name, key, old) => {
    const list = old.filter(c => c.bytes > 0 && !busy(c.path))
    if (list.length) out.push(find('versions', key, { name, detail: { n: list.length }, bytes: sum(list, 'bytes'), files: sum(list, 'files'), paths: list.map(c => c.path), handling: 'hold', preselected: true }))
  }
  for (const app of (await disk.children(env.LOCALAPPDATA, 2000)).items.filter(c => c.dir)) {
    const kids = (await disk.children(app.path, 200)).items
    const vers = kids.filter(c => c.dir && /^app-\d+(\.\d+)+/i.test(c.name))
    if (vers.length > 1 && kids.some(c => !c.dir && lc(c.name) === 'update.exe')) {
      vers.sort((a, b) => verKey(b.name).localeCompare(verKey(a.name)))
      push(app.name, lc(app.name), vers.slice(1))
    }
  }
  // Roblox: the player and Studio each have their own version folder, so the newest of each kind stays.
  const roblox = (await disk.children(j(env.LOCALAPPDATA, 'Roblox', 'Versions'), 100)).items.filter(c => c.dir && /^version-[0-9a-f]+$/i.test(c.name))
  const kinds = new Map()
  for (const v of roblox) {
    const exe = (await disk.children(v.path, 400)).items.find(f => !f.dir && /^roblox(player|studio)beta\.exe$/i.test(f.name))
    if (!exe) continue
    const k = lc(exe.name)
    if (!kinds.has(k)) kinds.set(k, [])
    kinds.get(k).push({ ...v, at: exe.newest })
  }
  const old = [...kinds.values()].flatMap(l => l.sort((a, b) => b.at - a.at).slice(1))
  push('Roblox', 'roblox', old)
  return out
}

module.exports = { run, verKey }
