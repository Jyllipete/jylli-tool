'use strict'
// What the PC and the game were like: the graphics driver, the Windows update level, the game's file version and the tweaks in
// place. The live tuner keys its results on it and a slowdown is blamed on what changed in it (lib/games/regress.js).
const crypto = require('crypto')

/** One read-only query. pid: the running game, or null. */
function script(pid) {
  const id = Number.isInteger(pid) && pid > 0 ? pid : 0
  return `$ErrorActionPreference = 'SilentlyContinue'
Get-CimInstance Win32_VideoController | Where-Object { $_.PNPDeviceID -like 'PCI*' } | Sort-Object Name | ForEach-Object { Write-Output ('DRV|' + $_.DriverVersion + '|' + $_.Name) }
Write-Output ('UBR|' + (Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion').UBR)
if (${id} -gt 0) { $p = Get-Process -Id ${id}; if ($p.Path) { Write-Output ('VER|' + (Get-Item -LiteralPath $p.Path).VersionInfo.FileVersion) } }`
}

function parse(out) {
  const lines = String(out || '').split(/\r?\n/).map(l => l.trim())
  const gpus = lines.filter(l => l.startsWith('DRV|')).map(l => l.split('|')).filter(p => p[1])
  const value = tag => { const l = lines.find(x => x.startsWith(tag + '|')); const v = l ? l.slice(tag.length + 1).trim() : ''; return v ? v.slice(0, 60) : null }
  return {
    driver: gpus.length ? gpus.map(p => p[1]).join('/') : null,
    gpu: gpus.length ? gpus.map(p => p[2]).join(' + ').slice(0, 120) : null,
    ubr: /^\d+$/.test(value('UBR') || '') ? value('UBR') : null,
    gameVersion: value('VER'),
  }
}

/** A short mark of which tweaks are applied; it only has to change when they do. */
function tweakHash(settings) {
  const ids = Object.keys(settings || {}).filter(k => k.startsWith('tweak_') && settings[k] === 'applied').sort()
  return crypto.createHash('sha1').update(ids.join(',')).digest('hex').slice(0, 8)
}

const MAX_CHANGES = 150
const TEMPORARY = /^(pulse|compete|pulse-fix-mouse)(:|$)/     // put back when the game or the session ends

/** The changes from the journal that are in place now: { control or 'tweak:<id>': when it was applied }, newest 150. */
function activeChanges(entries) {
  const out = {}
  let n = 0
  for (const e of [...(entries || [])].sort((a, b) => b.ts - a.ts)) {
    if (!e || e.action !== 'apply' || e.undoneBy || e.result === 'error' || e.via === 'undo' || e.via === 'game-watcher' || e.via === 'safety-revert') continue
    const key = e.control ? String(e.control) : e.tweakId ? 'tweak:' + e.tweakId : ''
    if (!key || TEMPORARY.test(key) || key in out) continue
    out[key.slice(0, 80)] = e.ts
    if (++n >= MAX_CHANGES) break
  }
  return out
}

module.exports = { script, parse, tweakHash, activeChanges }
