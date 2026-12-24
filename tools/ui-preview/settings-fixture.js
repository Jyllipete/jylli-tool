'use strict'
// Settings tab scenes: the REAL lib/settings service and update reducer on a synthetic data folder. Preview with
// `node tools/ui-preview/serve.js 5188` + /app?st=full|first|avail|downloading|ready|offline|dev|nolink|broken|fail[&tier=free][&lang=fi]
const fs = require('fs')
const os = require('os')
const path = require('path')
const Service = require('../../lib/settings')
const U = require('../../lib/settings/update-state')
const M = require('../../lib/settings/model')

let dir = null
function dataDir() {
  if (dir) return dir
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jt-settings-preview-'))
  const put = (rel, kb) => { const f = path.join(dir, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, Buffer.alloc(Math.round(kb * 1024))) }
  put('jt_settings.json', 38); put('jt_journal.jsonl', 412); put('snapshots/before.json', 96); put('fivem-backups/graphics.xml', 240); put('sessions/one.json', 1850)
  put('pulse-debriefs/two.json', 320); put('jt_log.txt', 770); put('jt_network.json', 64); put('jt_gpu.json', 22); put('Cache/data_1', 8200); put('Code Cache/js', 3100)
  return dir
}

const CHANGED = { premiumWelcome: { v: 1, completedAt: 1 }, theme: 'violet', uiSounds: true, motionMode: 'snappy', startAtLogin: true, startInTray: true, hideOnGame: true, silentModeEnabled: true }
const stateOf = ctx => ctx.st || 'full'

function settingsFor(ctx) { return stateOf(ctx) === 'first' ? {} : CHANGED }

function service(ctx) {
  const st = stateOf(ctx)
  return Service.create({
    facts: () => ({ appVersion: require('../../package.json').version, electron: '45.0.0', chrome: '146.0.0.0', node: '24.20.0', os: 'Windows 11 Home (10.0.26200)', arch: 'x64', installPath: 'C:\\Users\\Preview\\AppData\\Local\\Programs\\jylli-tool', dataPath: dataDir(), packaged: st !== 'dev' }),
    isAdmin: async () => st !== 'nolink',
    startupTaskExists: async () => st !== 'broken' && st !== 'first',
    loadSettings: () => settingsFor(ctx),
    isPremium: () => ctx.premium,
  })
}

function update(ctx) {
  const st = stateOf(ctx), at = Date.now() - 12 * 60000
  const s = U.initial({ lastCheckAt: at })
  if (st === 'dev') return U.initial({ status: 'unsupported' })
  if (st === 'first') return U.initial()
  if (st === 'avail') return U.reduce(s, { type: 'available', version: '1.7.0', at })
  if (st === 'downloading') return U.reduce(U.reduce(s, { type: 'download' }), { type: 'progress', percent: 62 })
  if (st === 'ready') return U.reduce(s, { type: 'downloaded', version: '1.7.0' })
  if (st === 'offline') return U.reduce(s, { type: 'error', message: 'net::ERR_INTERNET_DISCONNECTED' })
  return U.reduce(s, { type: 'not-available', at })
}

/** undefined = not ours: the generic fixtures answer. */
function respond(name, args, ctx) {
  const st = stateOf(ctx), fail = st === 'fail'
  if (name === 'settings2Info') return fail ? null : service(ctx).info()
  if (name === 'settings2Usage') return fail ? { ok: false, reason: 'unreadable' } : service(ctx).usage()
  if (name === 'settings2UpdateState') return fail ? null : update(ctx)
  if (name === 'settings2Export') return { ok: true, file: 'C:\\Users\\Preview\\Documents\\jylli-tool-settings-2026-11-29.json', count: 24 }
  if (name === 'settings2Import') {
    const doc = { format: 'jylli-settings', v: 1, values: { theme: 'amber', colorScheme: 'dark', uiSounds: false, startAtLogin: false, motionMode: 'snappy', 'discordPresence.detail': 'minimal', analyticsConsent: true, applyMode: 'sometimes' } }
    return Object.assign({ ok: true, file: 'gaming-pc.json' }, M.importPlan(settingsFor(ctx), doc, { premium: ctx.premium }))
  }
  if (name === 'settings2OpenData') return { ok: true }
  if (name === 'runTweakHealth') return { checked: 14, reverted: st === 'drift' ? ['game-mode', 'power-throttling'] : [], unknown: [] }   // the startup "no longer active" dialog covered every shot: now only --state st=drift raises it
  if (name === 'checkUpdate') return { ok: true, available: false }
  if (!ctx.st) return undefined
  if (name === 'loadSettings' || name === 'getSettings') return { premiumWelcome: { v: 1, completedAt: 1 }, language: ctx.lang, onboardingDone: true, toursEnabled: false, analyticsConsent: false, avTipDismissed: true, adminRelaunchDismissed: true, healthSnoozedUntil: 4102444800000, isPremium: ctx.premium, ...settingsFor(ctx) }
  if (name === 'authAccount') return fail ? null : st === 'nolink' ? { linked: false, discordUserId: null, profile: null } : undefined
  if (name === 'telemetryCapabilities' && fail) return null
  if (name === 'discordPresenceStatus' && fail) return null
  return undefined
}

module.exports = { respond }
