'use strict'
// The only list of what the FOV view may change, download and ask consent for (docs/FIVEM_EVIDENCE.md, "FOV changer").
// The control keys are read by the added block at the end of assets/fov/engine/.../GTAV.lua.

/** Bump when the warning text changes in substance: the player is then asked again. */
const CONSENT_VERSION = 1

/** Official Flawless Widescreen 1.0.15 portable x64 zip. Plain files only, checked against this hash before unpacking. */
const DOWNLOAD = {
  url: 'https://www.flawlesswidescreen.org/fws/flawlesswidescreen_x64.zip',
  sha256: 'b5a680469d3b87efeb208f3d87574235113553ebd9ee80f782f847601ec09d5a',
  bytes: 1463873,
}

/** Visual C++ 2010 SP1: the engine is 64-bit, its assembler helper 32-bit, so both are needed. Microsoft-signed installers only. */
const RUNTIMES = [
  { id: 'x64', dir: 'System32', url: 'https://download.microsoft.com/download/1/6/5/165255E7-1014-4D0A-B094-B6A430A6BFFC/vcredist_x64.exe' },
  { id: 'x86', dir: 'SysWOW64', url: 'https://download.microsoft.com/download/1/6/5/165255E7-1014-4D0A-B094-B6A430A6BFFC/vcredist_x86.exe' },
]
const RUNTIME_DLLS = ['msvcr100.dll', 'msvcp100.dll']

const MIN = -50
const MAX = 50
/** def = the Jylli preset (the values the team plays with); zero leaves the game's own view. */
const SLIDERS = [
  { id: 'fp', def: 8 },
  { id: 'zoom', def: 8 },
  { id: 'aim', def: 8 },
  { id: 'veh', def: 25 },
]
/** Third person is behind its own consent and its switch starts off: many servers ban for it. */
const THIRD = { id: 'tp', def: 0 }
const IDS = [...SLIDERS.map(s => s.id), THIRD.id]

const clamp = v => (Number.isFinite(Number(v)) ? Math.max(MIN, Math.min(MAX, Math.round(Number(v)))) : 0)

const preset = () => ({ ...Object.fromEntries(SLIDERS.map(s => [s.id, s.def])), tp: THIRD.def, bars: true, tpOn: false })

/** Anything stored or sent by the renderer -> a complete set of values inside the limits. Unknown keys are dropped. */
function clean(v, from) {
  const out = from ? { ...from } : preset()
  for (const id of IDS) if (v && v[id] !== undefined) out[id] = clamp(v[id])
  for (const k of ['bars', 'tpOn']) if (v && typeof v[k] === 'boolean') out[k] = v[k]
  return out
}

module.exports = { CONSENT_VERSION, DOWNLOAD, RUNTIMES, RUNTIME_DLLS, MIN, MAX, SLIDERS, THIRD, IDS, clamp, preset, clean }
