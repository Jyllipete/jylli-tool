'use strict'
// Personalize on a synthetic PC: the real engine (lib/look) over a pretend helper. Nothing in Windows is read or changed.
//   ?lk=      the default: everything supported, two monitors
//   ?lk=glass a glass theme already kept     ?lk=pending  a trial counting down
//   ?lk=fx    the effects engine set up, with effects on (without it the page shows the consent card)
//   ?lk=old   Windows 10 (no window styles)  ?lk=fail     the helper does not answer
const Look = require('../../lib/look')

let svc = null, helper = null, key = ''

function pretend(mode) {
  const caps = mode === 'old'
    ? { build: 19045, win11: false, colors: false, corners: false, material: false, glass: false, blurStrength: false, taskbarSeethrough: false }
    : { build: 26100, win11: true, colors: true, corners: true, material: true, glass: true, blurStrength: false, taskbarSeethrough: true }
  const S = { kept: {}, pending: null, changed: [] }
  const glass = { v: 1, windows: { enabled: true, material: 'glass', opacity: 89, tint: '#eef1f6', tintStrength: 38, corners: 'round' }, system: { appsLight: false }, excluded: ['photoshop.exe'], battery: 'reduce' }
  if (mode === 'glass' || mode === 'pending') { S.kept = glass; S.changed = ['appsLight', 'windows'] }
  if (mode === 'pending') S.pending = { doc: glass, secondsLeft: 12 }
  let engine = mode === 'fx' ? 'ready' : 'none'
  if (mode === 'fx') { S.kept = { v: 1, effects: { dock: { on: true, MaxScale: 150 }, taskbarStyle: { on: true, theme: 'DockLike' } } }; S.changed = ['effects'] }
  const status = () => {
    const sys = ((S.pending && S.pending.doc) || S.kept).system || {}
    return {
      version: 1, caps, kept: S.kept, pending: S.pending, changedByJylli: S.changed, off: {}, paused: null, windows: 4, sheets: 0, onBattery: false, highContrast: false, safeMode: false,
      needed: !!(S.kept.windows && S.kept.windows.enabled), ramMb: 22,
      engine: { state: engine, phase: '', percent: 0, error: '', tested: true, ramMb: engine === 'ready' && S.kept.effects ? 12 : 0 }, crashedOut: false,
      current: { settings: { ...Object.fromEntries(require('../../lib/look/catalog').SETTINGS.map(e => [e.id, e.def])), ...sys.settings }, appsLight: sys.appsLight !== false, systemLight: sys.systemLight === true, accent: sys.accent || '#4c7ddb', accentOnTaskbar: false, accentOnTitles: false, transparency: true, backgroundType: 0, position: 'fill',
        monitors: [{ id: 'one', x: 0, y: 0, w: 2560, h: 1440, scale: 100, path: '' }, { id: 'two', x: -1920, y: 180, w: 1920, h: 1080, scale: 100, path: '' }] },
    }
  }
  return {
    call: async (cmd, args = {}) => {
      if (mode === 'fail') throw new Error('helper-not-answering')
      if (cmd === 'engine') { engine = args.action === 'setup' ? 'ready' : 'none'; if (args.action === 'remove') delete S.kept.effects }
      if (cmd === 'apply') { S.pending = { doc: args.doc, secondsLeft: 15 } }
      if (cmd === 'keep' && S.pending) { S.kept = S.pending.doc; S.pending = null; S.changed = ['appsLight', 'accent', 'windows', ...Object.keys((S.kept.system || {}).settings || {}).map(k => 'set:' + k)] }
      if (cmd === 'revert') S.pending = null
      if (cmd === 'reset') { S.pending = null; if (args.what.includes('all')) { S.kept = {}; S.changed = [] } else { for (const k of args.what) { if (S.kept.system) { delete S.kept.system[k]; if (k.startsWith('set:') && S.kept.system.settings) delete S.kept.system.settings[k.slice(4)] } if (k === 'windows') delete S.kept.windows; S.changed = S.changed.filter(x => x !== k) } } return { ok: true, status: status(), result: { failed: [], notes: [] } } }
      if (cmd === 'windows') return { ok: true, list: [{ exe: 'chrome.exe', status: 'ok', ownTitleBar: true }, { exe: 'spotify.exe', status: 'ok', ownTitleBar: true }, { exe: 'notepad.exe', status: 'ok' }, { exe: 'discord.exe', status: 'ok', ownTransparency: true }, { exe: 'regedit.exe', status: 'elevated' }] }
      return { ok: true, status: status() }
    },
  }
}

async function respond(name, args, ctx) {
  const k = `${ctx.lk || ''}|${ctx.premium}`
  if (k !== key) {
    key = k
    helper = pretend(ctx.lk)
    let store = null
    svc = Look.create({ client: helper, isPremium: () => ctx.premium, state: { read: () => store, write: v => { store = v } }, pixels: () => null })
  }
  if (name === 'lookView') return svc.view()
  if (name === 'lookApply') return svc.apply(args[0])
  if (name === 'lookKeep') return svc.keep()
  if (name === 'lookRevert') return svc.revert()
  if (name === 'lookReset') return svc.reset(args[0], args[1])
  if (name === 'lookEngine') return svc.engine(args[0])
  if (name === 'lookPrograms') return svc.programs()
  if (name === 'lookTheme') return svc.themes(args[0], args[1] || {})
  if (name === 'lookTransparencyOn') return svc.view()
  return { ok: false, canceled: true }
}

module.exports = { respond }
