'use strict'
// Shoots design-5-preview.html through the preview harness (--file), never the real app.
//   node tools/redesign/shoot-preview.js [--jobs 3] [--out docs/redesign/shots/preview]
// Matrix: every screen in Jylli (dark, light) x (fi, en); Home and Design system in all 8 themes x 2 schemes (fi);
// Home, Windows and Cleanup at 1060x660, 1920x1080 and 150 % zoom (fi dark). Full page height (?full=1).
const { spawn } = require('child_process')
const fs = require('fs')
const path = require('path')
const ROOT = path.join(__dirname, '..', '..')
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d }
const OUT = path.resolve(ROOT, arg('out', 'docs/redesign/shots/preview'))
const JOBS = Number(arg('jobs', 3))
const SCREENS = ['system', 'home', 'auto', 'tweak', 'pulse', 'cleanup', 'first']
const THEMES = Object.keys(require(path.join(ROOT, 'docs', 'redesign', 'themes.json')).themes)

const runs = []
const add = (screen, theme, scheme, lang, size = '1280x820', zoom = null) => runs.push({ screen, theme, scheme, lang, size, zoom, name: `${screen}-${theme}-${scheme}-${lang}-${size}${zoom ? '-z' + zoom : ''}` })
for (const s of SCREENS) for (const sc of ['dark', 'light']) for (const l of ['fi', 'en']) add(s, 'jylli', sc, l)
for (const s of ['home', 'system', 'tweak']) for (const th of THEMES) for (const sc of ['dark', 'light']) if (th !== 'jylli') add(s, th, sc, 'fi')
add('auto', 'jylli', 'dark', 'fi', '1280x820'); runs[runs.length - 1].dialog = true; runs[runs.length - 1].name += '-dialog'
for (const s of ['home', 'tweak', 'cleanup']) { add(s, 'jylli', 'dark', 'fi', '1060x660'); add(s, 'jylli', 'light', 'fi', '1920x1080'); add(s, 'jylli', 'dark', 'fi', '1280x820', 1.5) }

fs.mkdirSync(OUT, { recursive: true })
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE
const electron = require(path.join(ROOT, 'node_modules', 'electron'))
let i = 0, done = 0, failed = 0
function one(r) {
  return new Promise(res => {
    const tmp = path.join(OUT, '.tmp', r.name)
    const q = `screen=${r.screen}&theme=${r.theme}&scheme=${r.scheme}&lang=${r.lang}&chrome=0&full=1${r.dialog ? '&dialog=1' : ''}`
    const a = [path.join(ROOT, 'tools', 'ui-preview', 'preview-main.js'), '--file', 'design-5-preview.html', '--query', q, '--size', r.size, '--out', tmp, '--tag', 'p', '--wait', '400']
    if (r.zoom) a.push('--zoom', String(r.zoom))
    const p = spawn(electron, a, { cwd: ROOT, env, stdio: 'ignore' })
    const kill = setTimeout(() => p.kill(), 90000)
    p.on('exit', () => {
      clearTimeout(kill)
      const png = (function find(d) { if (!fs.existsSync(d)) return null; for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) { const x = find(f); if (x) return x } else if (e.name.endsWith('.png')) return f } return null })(tmp)
      if (png) fs.copyFileSync(png, path.join(OUT, r.name + '.png')); else failed++
      fs.rmSync(tmp, { recursive: true, force: true })
      done++; console.log(`[${done}/${runs.length}] ${r.name}${png ? '' : ' FAILED'}`); res()
    })
  })
}
async function worker() { while (i < runs.length) await one(runs[i++]) }
Promise.all(Array.from({ length: JOBS }, worker)).then(() => { fs.rmSync(path.join(OUT, '.tmp'), { recursive: true, force: true }); console.log(`done: ${runs.length} shots, ${failed} failed -> ${OUT}`); process.exit(failed ? 1 : 0) })
