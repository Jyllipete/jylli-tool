'use strict'
// Folders of programs that have been removed. Jylli remembers which programs were installed and which folders carried their name; when a
// program disappears and its folder is still there, that folder is a leftover. Nothing is guessed about programs it never saw installed.
const { j, lc, find, sum, overlaps } = require('./common')

// folders that are never a removed program's, whatever the program list says
const PROTECTED = new Set(['microsoft', 'windows', 'windowsapps', 'modifiablewindowsapps', 'common files', 'windows defender', 'windows nt', 'windows mail',
  'windows media player', 'windows photo viewer', 'windows security', 'windowspowershell', 'internet explorer', 'dotnet', 'reference assemblies', 'msbuild', 'nvidia corporation',
  'nvidia', 'amd', 'intel', 'realtek', 'packages', 'programs', 'temp', 'google', 'mozilla', 'discord', 'steam', 'epic games', 'jylli tool', 'jylli-tool'])

const MIN_BYTES = 1048576
const SAVES = /^(saves?|savegames?|saved games?|savedata|profiles?|projects?|worlds?|recordings?|screenshots?|backups?)$|\.(sav|save|savegame)$/i
const SETTINGS = /^(config|settings|user data|userdata|preferences)$|^(settings|config|preferences)\.(json|ini|xml|cfg|yaml|yml)$/i

const norm = s => lc(s).replace(/\(.*?\)/g, ' ').replace(/\b(version|x64|x86|64-bit|32-bit)\b/g, ' ').replace(/\s+v?\d+(\.\d+)+.*$/, ' ').replace(/[^a-z0-9]+/g, '')
const bases = env => [env.LOCALAPPDATA, env.APPDATA, env.ProgramData, env.LOCALAPPDATA && j(env.LOCALAPPDATA, 'Programs'), env.ProgramFiles, env['ProgramFiles(x86)']].filter(Boolean)

/** Which folders belong to each installed program right now. -> { key: { name, folders:[] } } */
async function inventory(disk, env, programs) {
  const byName = new Map()
  for (const base of bases(env)) for (const c of (await disk.children(base, 3000)).items) if (c.dir && !PROTECTED.has(lc(c.name))) { const k = norm(c.name); if (k.length >= 4) { if (!byName.has(k)) byName.set(k, []); byName.get(k).push(c.path) } }
  const out = {}
  for (const p of programs) {
    const k = norm(p.name)
    if (k.length < 4) continue
    const folders = new Set(byName.get(k) || [])
    const loc = String(p.location || '').replace(/["']/g, '').replace(/\\+$/, '')
    if (loc && /^[a-z]:\\[^\\]+\\./i.test(loc) && !bases(env).some(b => lc(b) === lc(loc))) folders.add(loc)
    out[k] = { name: p.name, folders: [...folders] }
  }
  return out
}

async function flagsFor(disk, dir) {
  const flags = new Set()
  const queue = [[dir, 0]]
  while (queue.length && flags.size < 2) {
    const [p, depth] = queue.shift()
    for (const c of (await disk.children(p, 300)).items) {
      if (SAVES.test(c.name)) flags.add('saves')
      else if (SETTINGS.test(c.name)) flags.add('settings')
      if (c.dir && depth < 2) queue.push([c.path, depth + 1])
    }
  }
  return [...flags]
}

/** deps: programs = [{name, location}], memory = what earlier scans remembered. -> { finds, memory } */
async function run({ disk, env, covered, programs, memory, running = [], now }) {
  if (!programs || !programs.length) return { finds: [], memory }   // an empty list means the question failed, not that everything was removed
  const current = await inventory(disk, env, programs)
  const next = { ...(memory || {}) }
  for (const [k, v] of Object.entries(current)) next[k] = { name: v.name, folders: [...new Set([...((next[k] && next[k].folders) || []), ...v.folders])], removed: null }
  const inUse = Object.values(current).flatMap(v => v.folders)
  const finds = []
  for (const [k, v] of Object.entries(next)) {
    if (current[k]) continue
    // a renamed or upgraded program often keeps a near-identical name: that folder is still its home
    if (Object.keys(current).some(c => c.includes(k) || k.includes(c))) { delete next[k]; continue }
    const items = []
    for (const s of await disk.size(v.folders)) {
      if (!s || !s.dir || overlaps(inUse, s.path) || overlaps(covered, s.path) || running.some(exe => overlaps([s.path], exe))) continue
      items.push(s)
    }
    if (!items.length) { delete next[k]; continue }
    next[k].removed = v.removed || now
    if (sum(items, 'bytes') < MIN_BYTES) continue
    const flags = [...new Set((await Promise.all(items.map(i => flagsFor(disk, i.path)))).flat())]
    finds.push(find('leftovers', k, { name: v.name, detail: { since: next[k].removed }, bytes: sum(items, 'bytes'), files: sum(items, 'files'), paths: items.map(i => i.path), handling: 'hold', lane: 'review', flags, preselected: !flags.length }))
  }
  return { finds: finds.sort((a, b) => b.bytes - a.bytes), memory: next }
}

module.exports = { run, inventory, norm }
