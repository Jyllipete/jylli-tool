'use strict'
// Fits a game's own settings to this PC (docs/GAMECONFIG_EVIDENCE.md). Pure. It only ever makes a game cheaper to run or removes a
// delay; it never raises quality, never touches resolution or textures, and leaves quality alone when the game already reaches the
// screen's refresh rate. The graphics-card grading is a rule of thumb, used only while there is no recorded FPS for the game.

const REACHES = 0.95          // average FPS at or above this share of the refresh rate counts as "already there"
const U = '/Script/FortniteGame.FortGameUserSettings|'

// Quality keys that cost frame time, with the lowest step they are taken to.
const STEP_DOWN = {
  'setting.videocfg_shadow_detail': 0, 'setting.videocfg_particle_detail': 0, 'setting.videocfg_ao_detail': 0,
  [U + 'sg.ShadowQuality']: 0, [U + 'sg.EffectsQuality']: 0, [U + 'sg.PostProcessQuality']: 0, [U + 'sg.FoliageQuality']: 0, [U + 'sg.AntiAliasingQuality']: 1,
}
const MSAA = ['0', '2', '4', '8']

/** How hard the screen is to feed (1 = 1080p at 60 Hz) against what the card can be expected to feed. */
function headroomShort(pc) {
  const need = (Number(pc.width) * Number(pc.height)) / (1920 * 1080) * (Number(pc.hz) / 60)
  const v = Number(pc.vramMB) || 0
  const power = pc.integrated ? 1 : !v ? null : v < 6000 ? 2 : v < 8000 ? 4 : v < 11500 ? 6 : 8
  return power != null && Number.isFinite(need) && need > power
}

/** 'measured-ok' | 'measured-short' | 'estimate-short' | 'estimate-ok' */
function basisOf(pc, fps) {
  if (Number(fps) > 0 && Number(pc.hz) > 0) return fps >= pc.hz * REACHES ? 'measured-ok' : 'measured-short'
  return headroomShort(pc) ? 'estimate-short' : 'estimate-ok'
}
const needsQuality = basis => basis === 'measured-short' || basis === 'estimate-short'

function lowered(row, hz) {
  const cur = String(row.current), n = Number(cur)
  if (row.key in STEP_DOWN) return Number.isInteger(n) && n > STEP_DOWN[row.key] ? String(n - 1) : null
  if (row.key === 'setting.msaa_samples') { const i = MSAA.indexOf(cur); return i > 1 ? MSAA[i - 1] : null }
  if (row.key === U + 'bShowGrass') return /^true$/i.test(cur) ? 'False' : null
  if (row.key === 'renderDistance') return n > 12 ? String(Math.max(12, n - 4)) : null
  if (row.key === 'entityShadows') return /^true$/i.test(cur) ? 'false' : null
  return null
}

/** rows: lib/gameconfig read() rows. pc: { width, height, hz, vramMB, integrated }. -> { basis, items: [{ key, from, to, why }] } */
function fit(rows, pc, fps) {
  const basis = basisOf(pc, fps), items = []
  const add = (row, to, why) => items.push({ key: row.key, from: String(row.current), to, why })
  for (const row of rows || []) {
    const n = Number(row.current)
    if (row.rec != null) { if (row.recOpen) add(row, row.rec, row.why); continue }
    // A frame cap below the refresh rate holds the game back whatever the hardware.
    if (row.key === U + 'FrameRateLimit' && n > 0 && n < pc.hz) { add(row, '0', 'cap'); continue }
    if (row.key === 'maxFps' && n < pc.hz && n < 260) { add(row, '260', 'cap'); continue }
    if (needsQuality(basis)) { const to = lowered(row, pc.hz); if (to != null) add(row, to, 'quality') }
  }
  return { basis, items }
}

module.exports = { fit, basisOf, needsQuality, headroomShort, REACHES }
