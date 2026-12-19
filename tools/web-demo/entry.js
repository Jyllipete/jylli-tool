// The website demo: the real renderer with `window.api` answered in the visitor's own tab by the preview fixtures
// (the real lib/ services on a made-up PC). Nothing is sent anywhere and nothing on the visitor's computer is touched.
const dispatch = require('../ui-preview/dispatch')

/* global __API_KEYS__ */
const params = new URLSearchParams(location.search)
const lang = params.get('lang') === 'fi' ? 'fi' : 'en'
const ctx = { lang, premium: true, ga: 'full', ap: 'full', su: 'full', rs: 'full', sc: 'full', dv: 'full', px: 'full', hs: 'full', fx: 'ok', rp: 'full', sb: 'ok', gx: 'idle', lock: '', avatar: '', st: '', hm: 'healthy', nt: 'ethernet', cm: 'x3d', gp: 'nvidia', pw: 'desktop', wn: 'open', lt: 'calm', pu: 'idle' }

const subs = new Map()
const push = (name, data) => { for (const cb of subs.get(name) || []) { try { cb(data) } catch (e) { console.error(e) } } }
const sender = { id: 1, isDestroyed: () => false, send: (_, name, data) => setTimeout(() => push(name, clone(data)), 0) }
const clone = v => (v === undefined ? null : JSON.parse(JSON.stringify(v, (_, x) => (typeof x === 'function' ? undefined : x))))

// ── what a visitor is told ──
const TEXT = {
  en: { done: 'Demo: nothing changed on your PC', off: 'Not available in the demo' },
  fi: { done: 'Demo: koneellasi ei muutettu mitään', off: 'Ei käytössä demossa' },
}
let toastEl = null, toastTimer = 0
function toast(kind) {
  if (!document.body) return
  if (!toastEl) {
    toastEl = document.createElement('div')
    toastEl.setAttribute('role', 'status')
    Object.assign(toastEl.style, { position: 'fixed', left: '50%', bottom: '40px', transform: 'translateX(-50%)', zIndex: '2147483647', padding: '10px 18px', borderRadius: '999px', background: '#8b7cf6', color: '#0d0b16', font: '600 14px "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif', boxShadow: '0 10px 30px rgba(0,0,0,.45)', pointerEvents: 'none', transition: 'opacity .2s' })
    document.body.appendChild(toastEl)
  }
  toastEl.textContent = TEXT[ctx.lang][kind]
  toastEl.style.opacity = '1'
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => { toastEl.style.opacity = '0' }, 2600)
}

// calls that would change something on a real PC: they run on the fake one, and the visitor is told so
const CHANGES = /^(?!get|on|off)[A-Za-z0-9]*?(Run|Apply|Undo|UndoRun|Fix|Restore|Create|Delete|Remove|Kill|Freeze|Thaw|DnsSet|PlanSet|PlanTidy|TimeoutSet|WakeSet|ModeSet|Pin|Unpin|FreeStandby|Toggle|Boost|Unboost|TuneAll|Trash|DisplaySet)$|^(runTweak|runFix|runAutoOpti|aoRun|aoUndo|applyBatch|applyGameTweak|applyRyzenAdj|createRestorePoint|journalUndo|cleanRam|killProcess|removeDevices|uninstallWin32Apps|installRuntimes|prepareDduReinstall|toggleGameShield|toggleUpdateGuard|gpuPowerLimitSet|gpuPowerLimitReset|startup2Switch|gameautoSet)$/

// calls that would leave the page
const BLOCKED = new Set(['close', 'minimize', 'maximize', 'relaunchAdmin', 'reboot', 'installUpdate', 'downloadUpdate', 'authLogout', 'authStart', 'openPath', 'saveTextFile', 'games2OpenFolder', 'games2PickExe', 'competeBrowse', 'replayOpenFolder', 'replayExport', 'restore2Open', 'restore2Export', 'startup2Reveal', 'startup2OpenSettings', 'devices2OpenApp', 'settings2OpenData', 'settings2Export', 'settings2Import', 'exportProfile', 'importProfile', 'history2Export', 'diag2ExportSave', 'latency2SessionExport', 'bios2Restart', 'openArmaSettings', 'openFivemHud', 'openFpsHudSettings', 'openPulseWindow', 'pulse2OpenCockpit', 'pulse2Hud'])
const LINKS = /^(discord\.gg|discord\.com|github\.com|jyllitool\.netlify\.app)$/
function openExternal(url) {
  let u = null
  try { u = new URL(String(url)) } catch { /* not a link */ }
  if (u && u.protocol === 'https:' && LINKS.test(u.hostname)) { window.open(u.href, '_blank', 'noopener'); return { ok: true } }
  toast('off'); return { ok: false }
}

let saved = {}   // settings the visitor changed (theme, language…) for as long as the tab lives
async function call(name, args) {
  if (name === 'openExternal') return openExternal(args[0])
  if (BLOCKED.has(name)) { toast('off'); return { ok: false, cancelled: true } }
  if (name === 'saveSettings' && args[0] && typeof args[0] === 'object') { saved = { ...saved, ...args[0] }; if (args[0].language === 'en' || args[0].language === 'fi') ctx.lang = args[0].language }
  let r
  try { r = await dispatch(name, args, sender, ctx) } catch (e) { console.warn('demo ' + name + ': ' + (e && e.message)); return { ok: false, error: 'demo' } }
  if (r === undefined) { (window.__demoMissing || (window.__demoMissing = new Set())).add(name); return { ok: false, mock: 'no-fixture' } }
  if (CHANGES.test(name)) toast('done')
  if ((name === 'loadSettings' || name === 'getSettings') && r && typeof r === 'object') r = { ...r, ...saved }
  return clone(r)
}

const api = {}
for (const k of __API_KEYS__) {
  if (/^on[A-Z]/.test(k)) api[k] = cb => { if (!subs.has(k)) subs.set(k, new Set()); subs.get(k).add(cb); return () => subs.get(k)?.delete(cb) }
  else if (/^off[A-Z]/.test(k)) api[k] = () => { subs.delete('on' + k.slice(3)) }
  else api[k] = (...args) => call(k, clone(args))
}
window.api = api
window.__pushEvent = push
// fixtures without a sender (restore points, scheduler) queue their events here
globalThis.__previewEvents = { push: e => sender.send('mock-event', e.name, e.data), splice: () => [] }

// the website tells the demo when its own language switch is used
window.addEventListener('message', e => {
  const d = e.data
  if (e.origin !== location.origin || !d || d.type !== 'jylli-demo-lang' || (d.lang !== 'en' && d.lang !== 'fi') || d.lang === ctx.lang) return
  if (typeof window.setLanguage === 'function') window.setLanguage(d.lang)
})
