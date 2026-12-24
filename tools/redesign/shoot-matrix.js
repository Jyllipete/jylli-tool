// Screenshot matrix for the redesign: every tab, fixture state, flow and overlay, EN + FI, dark + light, in the preview harness (never the real app).
//   node tools/redesign/shoot-matrix.js --out docs/redesign/shots/before [--only <regex on job id>] [--lang en,fi] [--scheme dark,light] [--jobs 3] [--force] [--list]
// One harness run per (job, language, scheme). Output: <out>/<job>/<lang>-<scheme>/<lang>-<tier>-<size>[-<variant>]/<page>.png (+ report.txt with lint and console errors).
// A run is skipped when its report.txt exists (resume after an interruption), unless --force. Writes <out>/index.md with run counts and failures.
'use strict'
const { spawn } = require('child_process')
const fs = require('fs')
const path = require('path')

const ROOT = path.join(__dirname, '..', '..')
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i >= 0 ? (process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : true) : d }
const OUT = path.resolve(String(arg('out', path.join(ROOT, 'docs', 'redesign', 'shots', 'before'))))
const ONLY = arg('only', null) ? new RegExp(String(arg('only'))) : null
const LANGS = String(arg('lang', 'en,fi')).split(',')
const SCHEMES = String(arg('scheme', 'dark,light')).split(',')
const JOBS = Number(arg('jobs', 3)) || 3
const FORCE = !!arg('force', false)
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe')

// the 25 tabs of js/routes.js as page:tab
const TABS = ['dashboard', 'windows-opti:windows', 'windows-opti:qol', 'hardware:cpumem', 'hardware:gpu', 'hardware:power', 'network', 'fixes',
  'pulse', 'game-opti', 'app-optimizer', 'fivem', 'latency-monitor', 'replay', 'cleanup', 'debloater', 'startup-manager',
  'preflight', 'process-manager', 'devices', 'bios-tuner', 'scheduler', 'restore-points', 'changelog', 'settings']
const LOCKED = ['pulse', 'game-opti', 'fivem', 'latency-monitor', 'bios-tuner', 'scheduler', 'hardware:cpumem', 'hardware:gpu', 'hardware:power']

const variants = (key, list) => ['--variants', list.map(v => key + '=' + v).join('|')]
// states served by serve.js /app?... (listed in docs/CodeMap.md) on the page that shows them
const stateJob = (key, page, list, extra = []) => ({ id: 'state-' + key, args: ['--pages', page, ...variants(key, list), ...extra] })
// runner jobs: the harness scene runners on the real services over a synthetic PC
const runnerJob = (id, flag, key, list, extra = []) => ({ id: 'scene-' + id, args: [flag, ...(list ? variants(key, list) : []), ...extra] })

// overlays: JS run after boot, shot as overlay-<name>.png. No semicolons (the harness splits on them); async IIFEs separate statements with newlines.
const ov = pairs => ['--overlay', pairs.map(([n, js]) => n + '=' + js).join(';')]
const sleepJs = ms => `await new Promise(r => setTimeout(r, ${ms}))`
const IIFE = body => `(async () => {\n${body}\n})()`

const JOBS_LIST = [
  { id: 'tabs', args: ['--pages', TABS.join(','), '--lint'] },
  { id: 'tabs-free', args: ['--tier', 'free', '--pages', LOCKED.join(',')] },
  { id: 'tabs-small', args: ['--size', '1060x660', '--pages', TABS.join(',')], langs: ['fi'], schemes: ['dark'] },
  stateJob('ga', 'game-opti', ['full', 'first', 'empty', 'legacy', 'running', 'fail']),
  stateJob('ap', 'app-optimizer', ['full', 'first', 'none', 'legacy', 'gaming', 'fail']),
  stateJob('su', 'startup-manager', ['full', 'first', 'legacy', 'lean', 'noadmin', 'noboot', 'done', 'fail']),
  stateJob('rs', 'restore-points', ['full', 'covered', 'uncovered', 'stale', 'empty', 'off', 'policy', 'noadmin', 'returned', 'failed-return', 'unreadable', 'fail']),
  stateJob('sc', 'scheduler', ['full', 'first', 'legacy', 'running', 'failing', 'missed', 'noadmin', 'fail']),
  stateJob('dv', 'devices', ['full', 'real', 'first', 'gone', 'denied', 'noprobe', 'fail']),
  stateJob('px', 'process-manager', ['full', 'frozen', 'noadmin', 'nocpu', 'fail']),
  stateJob('hs', 'changelog', ['full', 'empty', 'fail', 'undofail']),
  stateJob('fx', 'fixes', ['ok', 'checkfail', 'rp', 'partial', 'fail']),
  stateJob('rp', 'replay', ['full', 'empty', 'old', 'fail']),
  stateJob('st', 'settings', ['full', 'first', 'avail', 'downloading', 'ready', 'offline', 'dev', 'nolink', 'broken', 'fail']),
  // game automation lives in Games > Automation: open the segment, then shoot it per state
  { id: 'state-gx', args: ['--pages', 'game-opti', ...variants('gx', ['idle', 'playing', 'ended', 'failed', 'degraded', 'off', 'paused', 'fail']),
    ...ov([['automation', IIFE(`document.querySelector('.j-seg-item[data-id="auto"]')?.click()\n${sleepJs(900)}\n'automation'`)]])] },
  // Discord gate (Keyring): the app never boots, the sign-in screen is the page
  { id: 'gate', args: ['--pages', 'dashboard', ...variants('lock', ['idle', 'waiting', 'browserfail', 'denied', 'notmember', 'offline', 'timeout', 'granted', 'granted-free', 'expired', 'saved', 'cancelled', 'banned', 'error'])] },
  runnerJob('home', '--home', 'hm', ['attention', 'healthy', 'first', 'fail']),
  runnerJob('windows', '--win2', 'wn', ['open', 'applied', 'first', 'fail']),
  runnerJob('network', '--net2', 'nt', ['ethernet', 'wifi-weak', 'lossy', 'first', 'fail']),
  runnerJob('cpumem', '--cpumem', 'cm', ['x3d', 'hybrid', 'pressure', 'first', 'fail']),
  runnerJob('gpu', '--gpu', 'gp', ['nvidia', 'hybrid', 'hot', 'amd', 'first', 'fail']),
  runnerJob('power', '--power', 'pw', ['desktop', 'laptop', 'clutter', 'blocked', 'first', 'fail']),
  runnerJob('latency', '--latency', 'lt', ['spiky', 'calm', 'counters', 'limit', 'recording', 'empty', 'first', 'fail']),
  runnerJob('pulse', '--pulse', 'pu', ['live', 'idle', 'hitchy', 'debrief', 'fail']),
  runnerJob('fivem', '--fivem', 'fv', ['clean', 'lossy', 'home', 'partial', 'noinstall', 'first', 'fail']),
  runnerJob('diagnostics', '--diagnostics', 'dx', ['clean', 'first', 'fail']),
  runnerJob('debloat-default', '--debloat', null, null),
  runnerJob('debloat', '--debloat', 'debloat', ['drift', 'empty', 'fail']),
  runnerJob('boot', '--boot', 'bt', ['first', 'returning', 'changed', 'slow', 'fail']),
  { id: 'scene-auto-opti', args: ['--auto-opti'] },
  { id: 'scene-auto-opti-max', args: ['--auto-opti', '--ao-max'] },
  { id: 'scene-tours', args: ['--tours', '--pages', 'dashboard,windows-opti:windows,network,cleanup,preflight'] },
  // first launch: step through the six Arrival scenes
  { id: 'scene-arrival', args: ['--arrival', '--pages', 'dashboard', ...ov([
    ['2-about', IIFE(`document.querySelector('[data-act=begin]')?.click()\n${sleepJs(1200)}\n'a2'`)],
    ['3-dossier', IIFE(`let i = 0
while (i++ < 4) {
 document.querySelector('[data-act=next]')?.click()
 ${sleepJs(300)}
}\n${sleepJs(1500)}\n'a3'`)],
    ['4-suggest', IIFE(`document.querySelector('[data-act=next]')?.click()\n${sleepJs(2500)}\n'a4'`)],
    ['5-ask', IIFE(`(document.querySelector('[data-act=keep]') || document.querySelector('[data-act=next]'))?.click()\n${sleepJs(1200)}\n'a5'`)],
    ['6-ready', IIFE(`(document.querySelector('[data-act=consent-no]') || document.querySelector('[data-act=next]'))?.click()\n${sleepJs(1200)}\n'a6'`)],
  ])] },
  { id: 'overlays', args: ['--pages', 'dashboard', ...ov([
    ['palette', IIFE(`openCmdPalette()\n${sleepJs(300)}\n'palette'`)],
    ['palette-symptom', IIFE(`const i = document.getElementById('cmd-input')\ni.value = 'stutter'\ni.dispatchEvent(new Event('input', { bubbles: true }))\n${sleepJs(300)}\n'symptom'`)],
    ['palette-settings', IIFE(`const i = document.getElementById('cmd-input')\ni.value = 'language'\ni.dispatchEvent(new Event('input', { bubbles: true }))\n${sleepJs(300)}\n'settings'`)],
    ['shortcuts', IIFE(`closeCmdPalette?.()\nopenShortcutSheet()\n${sleepJs(300)}\n'shortcuts'`)],
    ['toast-undo', IIFE(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))\ntoast('Applied', 'Network: DNS changed', 'ok', 60000, { action: { label: 'Undo', run() {} } })\ntoast('Restore point created', 'You can return to this any time', 'info', 60000)\ntoast('Could not apply', 'Access is denied', 'error', 60000)\n${sleepJs(500)}\n'toast'`)],
    ['confirm', IIFE(`showConfirm({ title: 'Apply 3 changes?', body: 'Three Windows settings change. You can undo them in History.', okText: 'Apply', okStyle: 'info', icon: 'fa-bolt' }).catch(() => {})\n${sleepJs(500)}\n'confirm'`)],
    ['whatsnew', IIFE(`document.querySelector('#confirm-modal .btn-cancel, #confirm-modal [data-cancel]')?.click()\nshowWhatsNew('1.6.3')\n${sleepJs(500)}\n'whatsnew'`)],
  ])] },
  { id: 'windows', args: ['--windows', '--pages', 'dashboard'], schemes: ['dark'] },
  { id: 'gallery', args: ['--gallery'], schemes: ['dark', 'light'], langs: ['en'] },
]

function runOne(job, lang, scheme) {
  const tag = `${lang}-${scheme}`
  const outDir = path.join(OUT, job.id)
  const report = path.join(outDir, tag, 'report.txt')
  if (!FORCE && fs.existsSync(report)) return Promise.resolve({ job: job.id, tag, status: 'skipped' })
  const args = [path.join(ROOT, 'tools', 'ui-preview', 'preview-main.js'), '--out', outDir, '--tag', tag, '--lang', lang, '--scheme', scheme, ...job.args]
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE
  return new Promise(resolve => {
    const t0 = Date.now()
    const p = spawn(ELECTRON, args, { cwd: ROOT, env, windowsHide: true })
    let out = ''
    p.stdout.on('data', d => { out += d }); p.stderr.on('data', d => { out += d })
    const kill = setTimeout(() => { try { p.kill() } catch {} }, 15 * 60 * 1000)
    p.on('close', code => {
      clearTimeout(kill)
      const bad = (/NEVER BECAME READY|timeout:|TIMEOUT/.test(out) ? 'timeout/never ready; ' : '') + (code ? 'exit ' + code : '')
      resolve({ job: job.id, tag, status: bad ? 'FAIL ' + bad : 'ok', secs: Math.round((Date.now() - t0) / 1000) })
    })
  })
}

async function main() {
  const todo = []
  for (const job of JOBS_LIST) {
    if (ONLY && !ONLY.test(job.id)) continue
    for (const lang of (job.langs || LANGS).filter(l => LANGS.includes(l))) for (const scheme of (job.schemes || SCHEMES).filter(s => SCHEMES.includes(s))) todo.push([job, lang, scheme])
  }
  if (arg('list', false)) { for (const [j, l, s] of todo) console.log(`${j.id} ${l}-${s}`); console.log(todo.length + ' runs'); return }
  fs.mkdirSync(OUT, { recursive: true })
  const results = []
  let next = 0
  const worker = async () => {
    while (next < todo.length) {
      const [job, lang, scheme] = todo[next++]
      const r = await runOne(job, lang, scheme)
      results.push(r)
      console.log(`[${results.length}/${todo.length}] ${r.job} ${r.tag}: ${r.status}${r.secs ? ' (' + r.secs + ' s)' : ''}`)
    }
  }
  await Promise.all(Array.from({ length: JOBS }, worker))
  // index: PNG counts per job + failures
  const count = dir => { let n = 0; const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (e.isDirectory()) walk(path.join(d, e.name)); else if (/\.png$/.test(e.name)) n++ } }; try { walk(dir) } catch {} return n }
  const lines = ['# Screenshot matrix', '', `Generated by \`tools/redesign/shoot-matrix.js\` on ${new Date().toISOString().slice(0, 10)}. Output folder: \`${path.relative(ROOT, OUT).replace(/\\/g, '/')}\`.`, '', '| Job | PNGs | Runs |', '|---|---|---|']
  for (const job of JOBS_LIST) { const dir = path.join(OUT, job.id); if (!fs.existsSync(dir)) continue; lines.push(`| ${job.id} | ${count(dir)} | ${results.filter(r => r.job === job.id).map(r => r.tag + ':' + r.status).join(', ') || '(earlier run)'} |`) }
  const fails = results.filter(r => /^FAIL/.test(r.status))
  lines.push('', fails.length ? '## Failed runs\n' + fails.map(r => `- ${r.job} ${r.tag}: ${r.status}`).join('\n') : 'No failed runs.')
  fs.writeFileSync(path.join(OUT, 'index.md'), lines.join('\n') + '\n')
  console.log(`done: ${results.length} runs, ${fails.length} failed`)
}

main().catch(e => { console.error(e); process.exit(1) })
