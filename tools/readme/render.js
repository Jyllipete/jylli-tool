// README pictures: npm run readme [-- --noshots]
// 1. Shoots the REAL interface with tools/ui-preview (Electron; sample PC, mock backend) in EN + FI, dark + light.
// 2. Frames the shots with scenes.html in a hidden headless browser and writes .github/readme/*.webp (+ social.png).
//    --noshots redoes only step 2, which needs no Electron and leaves the graphics card alone.
const { spawn, spawnSync } = require('child_process')
const http = require('http'), fs = require('fs'), path = require('path')
const COPY = require('./copy')

const ROOT = path.join(__dirname, '..', '..')
const SHOTS = path.join(ROOT, 'preview-out', 'readme')
const OUT = path.join(ROOT, '.github', 'readme')
const TMP = path.join(SHOTS, 'frames')
const FFMPEG = require(path.join(ROOT, 'node_modules', 'ffmpeg-static'))
const LANGS = ['en', 'fi'], SCHEMES = ['dark', 'light']
const SIZE = '1600x1025'

const RUNS = {
  ao: ['--auto-opti'],
  pulse: ['--pulse'],
  latency: ['--latency'],
  fivem: ['--fivem'],
  pages: ['--pages', 'dashboard,bios-tuner,debloater,replay', '--state', 'bs=back,rp=full', '--hm-state', 'healthy'],
}

const HERO = ['pages/dashboard', 'ao/ao-2-verdict', 'latency/lt-2-now', 'fivem/fv-1-overview', 'pages/bios-tuner']
const AUTO = ['ao/ao-1-scan', 'ao/ao-2-verdict', 'ao/ao-3b-proof', 'ao/ao-4b-run-mid', 'ao/ao-5-result']
// The crop keeps the tab and drops the sidebar and title bar. x/y/w are fractions of the screenshot.
const TILES = {
  'q-fps': ['pulse/pu-2-live', { x: .178, y: .198, w: .812 }],
  'q-driver': ['latency/lt-2-now', { x: .178, y: .198, w: .812 }],
  'q-fivem': ['fivem/fv-1-overview', { x: .178, y: .17, w: .812 }],
  'q-windows': ['pages/debloater', { x: .178, y: .17, w: .812 }],
  'q-bios': ['pages/bios-tuner', { x: .178, y: .165, w: .812 }],
  'q-replay': ['pages/replay', { x: .178, y: .198, w: .812 }],
}

function shoot() {
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE
  for (const scheme of SCHEMES) for (const [name, extra] of Object.entries(RUNS)) {
    const out = path.join(SHOTS, scheme)
    fs.rmSync(path.join(out, name), { recursive: true, force: true })
    console.log(`shooting ${scheme} ${name}`)
    const r = spawnSync(require(path.join(ROOT, 'node_modules', 'electron')), [path.join(ROOT, 'tools', 'ui-preview', 'preview-main.js'), '--out', out, '--tag', name,
      '--lang', LANGS.join(','), '--tier', 'premium', '--size', SIZE, '--zoom', '1.25', '--scheme', scheme, ...extra], { stdio: 'ignore', env })
    if (r.status) throw new Error(`screenshots failed: ${scheme} ${name}`)
  }
}

const shotUrl = (scheme, lang, ref) => {
  const [run, file] = ref.split('/')
  const rel = `preview-out/readme/${scheme}/${run}/${lang}-premium-${SIZE}/${file}.png`
  if (!fs.existsSync(path.join(ROOT, rel))) throw new Error('missing screenshot: ' + rel)
  return '/' + rel
}

const types = { '.html': 'text/html; charset=utf-8', '.png': 'image/png' }
function serve() {
  const server = http.createServer((req, res) => {
    const file = path.normalize(path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname)))
    if (!file.startsWith(ROOT + path.sep) || !types[path.extname(file)]) { res.writeHead(403).end(); return }
    fs.readFile(file, (e, b) => { if (e) res.writeHead(404).end(); else res.writeHead(200, { 'Content-Type': types[path.extname(file)] }).end(b) })
  })
  return new Promise(r => server.listen(0, '127.0.0.1', () => r(server)))
}

const sleep = ms => new Promise(r => setTimeout(r, ms))

// Any Chromium browser does: README_BROWSER, else the first one installed.
function findBrowser() {
  const pf = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA].filter(Boolean)
  const core = pf.map(d => path.join(d, 'Microsoft', 'EdgeCore')).filter(d => fs.existsSync(d))
    .flatMap(d => fs.readdirSync(d).map(v => path.join(d, v, 'msedge.exe')))
  const found = [process.env.README_BROWSER, ...pf.flatMap(d => [path.join(d, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(d, 'Google', 'Chrome', 'Application', 'chrome.exe')]), ...core].find(f => f && fs.existsSync(f))
  if (!found) throw new Error('no Edge or Chrome found: set README_BROWSER to a Chromium browser')
  return found
}

// Headless browser driven over the DevTools protocol, with its own throwaway profile.
async function launch() {
  const profile = path.join(SHOTS, 'browser-profile')
  fs.rmSync(profile, { recursive: true, force: true })
  const proc = spawn(findBrowser(), ['--headless=new', '--disable-gpu', '--remote-debugging-port=0', '--user-data-dir=' + profile,
    '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--hide-scrollbars', '--force-color-profile=srgb', 'about:blank'], { stdio: 'ignore' })
  const portFile = path.join(profile, 'DevToolsActivePort')
  let lines
  for (let i = 0; i < 200; i++) {
    if (fs.existsSync(portFile)) { lines = fs.readFileSync(portFile, 'utf8').split('\n'); if (lines[1]) break }
    await sleep(100)
  }
  if (!lines || !lines[1]) { proc.kill(); throw new Error('headless browser did not start') }
  const ws = new WebSocket(`ws://127.0.0.1:${lines[0].trim()}${lines[1].trim()}`)
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error('cannot reach the browser')) })
  const waiting = new Map()
  let id = 0
  ws.onmessage = e => {
    const m = JSON.parse(e.data), w = waiting.get(m.id)
    if (!w) return
    waiting.delete(m.id); clearTimeout(w.timer)
    if (m.error) w.no(new Error(w.method + ': ' + m.error.message)); else w.ok(m.result)
  }
  const send = (method, params = {}, sessionId) => new Promise((ok, no) => {
    const timer = setTimeout(() => no(new Error(method + ' timed out')), 60000)
    waiting.set(++id, { ok, no, method, timer })
    ws.send(JSON.stringify({ id, method, params, sessionId }))
  })
  return { send, close: async () => { await send('Browser.close').catch(() => {}); ws.close(); proc.kill() } }
}

async function open(browser, port, data) {
  const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' })
  const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true })
  const send = (method, params) => browser.send(method, params, sessionId)
  await send('Emulation.setDeviceMetricsOverride', { width: data.w, height: data.h, deviceScaleFactor: 1, mobile: false })
  await send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } })
  const run = async expression => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (r.exceptionDetails) throw new Error(expression + ': ' + r.exceptionDetails.text)
    return r.result.value
  }
  const page = { run, send, close: () => browser.send('Target.closeTarget', { targetId }) }
  await send('Page.navigate', { url: `http://127.0.0.1:${port}/tools/readme/scenes.html?d=${encodeURIComponent(JSON.stringify(data))}` })
  for (let i = 0; i < 150; i++) {
    const state = await run('window.__error || window.__ready || false').catch(() => false)
    if (state === true) { await sleep(350); return page }
    if (state) throw new Error('scene failed: ' + state)
    await sleep(100)
  }
  throw new Error('scene not ready: ' + data.kind)
}

async function grab(page, file) {
  const { data } = await page.send('Page.captureScreenshot', { format: 'png' })
  fs.writeFileSync(file, Buffer.from(data, 'base64'))
}

function ffmpeg(args) {
  const r = spawnSync(FFMPEG, ['-y', '-loglevel', 'error', ...args])
  if (r.status) throw new Error('ffmpeg: ' + r.stderr)
}
const webp = (png, out, quality = 88) => ffmpeg(['-i', png, '-c:v', 'libwebp', '-quality', String(quality), '-compression_level', '6', out])

async function still(browser, port, data, name) {
  const page = await open(browser, port, data)
  const png = path.join(TMP, name + '.png')
  await grab(page, png)
  webp(png, path.join(OUT, name + '.webp'))
  await page.close()
}

// Holds each screen, then crossfades to the next, looping. The first screen is also written as the still for reduced motion.
async function animation(browser, port, data, name, hold, stillName) {
  const page = await open(browser, port, data)
  const list = [], n = data.images.length, FADE = 6, STEP = 0.06
  let k = 0
  const frame = async seconds => {
    const png = path.join(TMP, `${name}-${String(k++).padStart(3, '0')}.png`)
    await sleep(60)
    await grab(page, png)
    list.push(`file '${png.replace(/\\/g, '/')}'`, `duration ${seconds}`)
  }
  for (let i = 0; i < n; i++) {
    const next = (i + 1) % n
    await page.run(`setFrame(${i}, ${next}, 0)`)
    await frame(hold)
    if (!i) webp(path.join(TMP, `${name}-000.png`), path.join(OUT, stillName + '.webp'))
    for (let f = 1; f <= FADE; f++) {
      await page.run(`setFrame(${i}, ${next}, ${f / (FADE + 1)})`)
      await frame(STEP)
    }
  }
  const concat = path.join(TMP, name + '.txt')
  fs.writeFileSync(concat, list.join('\n'))
  ffmpeg(['-f', 'concat', '-safe', '0', '-i', concat, '-fps_mode', 'vfr', '-c:v', 'libwebp_anim', '-quality', '82', '-compression_level', '6', '-loop', '0', path.join(OUT, name + '.webp')])
  await page.close()
}

async function compose() {
  fs.rmSync(TMP, { recursive: true, force: true })
  fs.mkdirSync(TMP, { recursive: true }); fs.mkdirSync(OUT, { recursive: true })
  const server = await serve(), port = server.address().port
  const browser = await launch()
  try {
  for (const lang of LANGS) for (const scheme of SCHEMES) {
    const tag = `${lang}-${scheme}`, copy = COPY[lang], shots = list => list.map(r => shotUrl(scheme, lang, r))
    await animation(browser, port, { kind: 'hero', w: 1600, h: 1300, scheme, copy, images: shots(HERO) }, `hero-${tag}`, 3.2, `hero-still-${tag}`)
    await animation(browser, port, { kind: 'shot', w: 1600, h: 1043, scheme, box: { x: 40, y: 34, w: 1520, h: 974 }, images: shots(AUTO) }, `auto-${tag}`, 2.4, `auto-still-${tag}`)
    await still(browser, port, { kind: 'loop', w: 1600, h: 470, scheme, copy, images: [] }, `loop-${tag}`)
    for (const [name, [ref, crop]] of Object.entries(TILES)) {
      await still(browser, port, { kind: 'shot', w: 1600, h: 934, scheme, crop, box: { x: 40, y: 34, w: 1520, h: 865 }, images: shots([ref]) }, `${name}-${tag}`)
    }
    console.log('composed', tag)
  }
  const social = { kind: 'social', w: 1280, h: 640, scheme: 'dark', copy: COPY.en, images: [shotUrl('dark', 'en', 'pages/dashboard')] }
  const page = await open(browser, port, social)
  await grab(page, path.join(OUT, 'social.png'))
  await page.close()
  } finally { await browser.close(); server.close() }
}

;(async () => {
  if (!process.argv.includes('--noshots')) shoot()
  await compose()
  const files = fs.readdirSync(OUT)
  console.log(files.length, 'pictures,', Math.round(files.reduce((a, f) => a + fs.statSync(path.join(OUT, f)).size, 0) / 1024), 'KB')
})().catch(e => { console.error(e); process.exit(1) })
