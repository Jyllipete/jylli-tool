// Website link preview (1200x630): npx electron tools/og-image/render.js <out.png> [version]
// Composes og.html from the release-banner screenshots (run `npm run banner -- <version>` first).
// Optional: --back <page> --front <page> --chips "a,b,c,d" (defaults are the 1.6.3 pages and words).
const { app, BrowserWindow } = require('electron')
const http = require('http'), fs = require('fs'), path = require('path')
const ROOT = path.join(__dirname, '..', '..')
const W = 1200, H = 630
const args = process.argv.slice(2)
const out = args.find(a => a.endsWith('.png'))
const version = args.find(a => /^\d+\.\d+\.\d+$/.test(a)) || require(path.join(ROOT, 'package.json')).version
if (!out) { console.error('usage: electron tools/og-image/render.js <out.png> [version]'); process.exit(1) }
const opt = name => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : null }
const back = opt('back') || 'scheduler', front = opt('front') || 'latency-monitor', chips = opt('chips')
const shots = path.join(ROOT, 'preview-out', `banner-${version}`, 'fi-premium-1600x1025')
for (const f of [front, back]) if (!fs.existsSync(path.join(shots, f + '.png'))) { console.error('missing screenshot: ' + path.join(shots, f + '.png')); process.exit(1) }
const types = { '.html': 'text/html; charset=utf-8', '.png': 'image/png', '.ico': 'image/x-icon' }

const server = http.createServer((req, res) => {
  const file = path.normalize(path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname)))
  if (!file.startsWith(ROOT) || !types[path.extname(file)]) { res.writeHead(403).end(); return }
  fs.readFile(file, (e, b) => { if (e) res.writeHead(404).end(); else res.writeHead(200, { 'Content-Type': types[path.extname(file)] }).end(b) })
})

async function main() {
  await app.whenReady()
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  const win = new BrowserWindow({ width: W, height: H, show: false, frame: false, useContentSize: true, webPreferences: { offscreen: true, sandbox: true, contextIsolation: true } })
  await win.loadURL(`http://127.0.0.1:${server.address().port}/tools/og-image/og.html?${new URLSearchParams({ v: version, back, front, ...(chips ? { chips } : {}) })}`)
  let ready = false
  for (let i = 0; i < 150 && !(ready = await win.webContents.executeJavaScript('window.__ready || false')); i++) await new Promise(r => setTimeout(r, 100))
  if (ready !== 'ok') { console.error('page not ready: ' + ready); app.exit(1); return }
  await new Promise(r => setTimeout(r, 600))
  const img = await win.webContents.capturePage()
  const s = img.getSize()
  fs.writeFileSync(path.resolve(out), (s.width === W && s.height === H ? img : img.resize({ width: W, height: H, quality: 'best' })).toPNG())
  console.log('wrote', path.resolve(out), `(captured ${s.width}x${s.height})`)
  app.exit(0)
}
app.on('window-all-closed', e => e.preventDefault())
main().catch(e => { console.error(e); app.exit(1) })
