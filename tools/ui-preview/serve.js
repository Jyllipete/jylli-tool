// Tiny static file server for browser-based previews (no dependencies): node tools/ui-preview/serve.js [port]
// Serves the repo root so pages such as tools/ui-preview/twin-demo.html can load css/, js/ and test fixtures.
// /app opens the REAL index.html with `window.api` answered by tools/ui-preview/fixtures.js (the same mock the Electron preview uses):
// no registry, services, PowerShell or network is ever touched. Add ?lang=fi&tier=free to change the fixture context, ?slow=2500 to make every answer slow.
const http = require('http'), fs = require('fs'), path = require('path')
const root = path.join(__dirname, '..', '..')
const port = Number(process.argv[2]) || 5177
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.woff2': 'font/woff2', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ps1': 'text/plain; charset=utf-8', '.csv': 'text/plain; charset=utf-8' }
const apiKeys = () => [...new Set([...fs.readFileSync(path.join(root, 'preload.js'), 'utf8').matchAll(/^\s{2}([A-Za-z0-9_]+):\s/gm)].map(m => m[1]))]

const SHIM = keys => `(() => {
  // previews are for looking: the page is silent in every browser (Web Audio goes through a zero gain, media is muted)
  const out = window.BaseAudioContext && Object.getOwnPropertyDescriptor(BaseAudioContext.prototype, 'destination')
  if (out && window.AudioContext) {
    const silent = new WeakMap()
    Object.defineProperty(AudioContext.prototype, 'destination', { configurable: true, get() {
      if (!silent.has(this)) { const g = this.createGain(); g.gain.value = 0; g.connect(out.get.call(this)); silent.set(this, g) }
      return silent.get(this)
    } })
  }
  const play = HTMLMediaElement.prototype.play
  HTMLMediaElement.prototype.play = function () { this.muted = true; return play.call(this) }
  const subs = new Map(), api = {}
  for (const k of ${JSON.stringify(keys)}) {
    if (/^on[A-Z]/.test(k)) api[k] = cb => { if (!subs.has(k)) subs.set(k, new Set()); subs.get(k).add(cb); return () => subs.get(k)?.delete(cb) }
    else if (/^off[A-Z]/.test(k)) api[k] = () => { subs.delete('on' + k.slice(3)) }
    else api[k] = (...args) => fetch('/__api/' + k + location.search, { method: 'POST', body: JSON.stringify(args, (_, v) => (typeof v === 'function' ? undefined : v)) }).then(r => r.json()).then(j => j.v)
  }
  window.api = api
  window.__pushEvent = (name, data) => { for (const cb of subs.get(name) || []) { try { cb(data) } catch {} } }
  // Fixtures that emit live events queue them on the server; the page polls them so it sees them as it would in the app.
  setInterval(() => fetch('/__events').then(r => r.json()).then(list => { for (const e of list) window.__pushEvent(e.name, e.data) }).catch(() => {}), 250)
})()`

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x')
  if (url.pathname === '/app') {
    const h = fs.readFileSync(path.join(root, 'index.html'), 'utf8').replace('<head>', '<head><script src="/__shim.js"></script>')
    res.writeHead(200, { 'Content-Type': types['.html'], 'Cache-Control': 'no-store' }).end(h); return
  }
  // The secondary windows (Cockpit, HUDs, FPS overlay settings) with the same mock api: /win/pulse-hud.html
  if (url.pathname.startsWith('/win/') && /^[\w-]+\.html$/.test(url.pathname.slice(5))) {
    let h
    try { h = fs.readFileSync(path.join(root, url.pathname.slice(5)), 'utf8') } catch { res.writeHead(404).end('not found'); return }
    res.writeHead(200, { 'Content-Type': types['.html'], 'Cache-Control': 'no-store' }).end(h.replace('<head>', '<head><base href="/"><script src="/__shim.js"></script>')); return
  }
  if (url.pathname === '/__events') { const q = globalThis.__previewEvents || (globalThis.__previewEvents = []); res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(q.splice(0))); return }
  if (url.pathname === '/__shim.js') { res.writeHead(200, { 'Content-Type': types['.js'], 'Cache-Control': 'no-store' }).end(SHIM(apiKeys())); return }
  if (url.pathname.startsWith('/__api/') && req.method === 'POST') {
    let body = ''
    req.on('data', c => { body += c })
    req.on('end', async () => {
      try {
        const dispatch = require('./dispatch')
        const q = globalThis.__previewEvents || (globalThis.__previewEvents = [])
        const sender = { id: 1, isDestroyed: () => false, send: (_, name, data) => { q.push({ name, data }); if (q.length > 500) q.splice(0, q.length - 500) } }
        const ctx = { lang: url.searchParams.get('lang') || 'en', premium: (url.searchParams.get('tier') || 'premium') === 'premium', ga: url.searchParams.get('ga') || 'full', ap: url.searchParams.get('ap') || 'full', su: url.searchParams.get('su') || 'full', rs: url.searchParams.get('rs') || 'full', sc: url.searchParams.get('sc') || 'full', dv: url.searchParams.get('dv') || 'full', px: url.searchParams.get('px') || 'full', hs: url.searchParams.get('hs') || 'full', fx: url.searchParams.get('fx') || 'ok', rp: url.searchParams.get('rp') || 'full', sb: url.searchParams.get('sb') || 'ok', gx: url.searchParams.get('gx') || 'playing', lock: url.searchParams.get('lock') || '', avatar: url.searchParams.get('avatar') || '', st: url.searchParams.get('st') || '', mode: url.searchParams.get('mode') || '', wf: url.searchParams.get('wf') || '', cl: url.searchParams.get('cl') || '' }
        for (const k of ['cp', 'hm', 'nt', 'cm', 'gp', 'pw', 'wn', 'dx', 'pu', 'fv', 'bt', 'lt', 'bs', 'pm']) ctx[k] = url.searchParams.get(k) || null
        ctx.up = url.searchParams.get('up') || null; ctx.lk = url.searchParams.get('lk') || null; ctx.th = url.searchParams.get('th') || null; ctx.scheme = url.searchParams.get('scheme') || null   // update card (update-fixture.js)
        ctx.arrival = url.searchParams.get('arrival') || null   // ?arrival=1|nogames opens the first-launch setup
        ctx.debloat = url.searchParams.get('db') || null   // ?db=fsos|drift|empty|fail for the Debloat tab
        const slow = Number(url.searchParams.get('slow')) || 0  // ?slow=2500 delays every answer, so the boot screen lasts like a real scan
        if (slow && !/^(loadSettings|getSettings)$/.test(url.pathname.slice(7))) await new Promise(r => setTimeout(r, slow))
        const v = await dispatch(url.pathname.slice(7), JSON.parse(body || '[]'), sender, ctx)
        res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ v: v === undefined ? null : v }))
      } catch (e) { res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ v: null, error: String(e && e.message || e) })) }
    })
    return
  }
  const rel = decodeURIComponent(url.pathname).replace(/^\/+/, '') || 'index.html'
  const file = path.normalize(path.join(root, rel))
  if (!file.startsWith(root) || /node_modules|\.git[\\/]/.test(file)) { res.writeHead(403).end(); return }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404).end('not found'); return }
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' }).end(buf)
  })
}).listen(port, '127.0.0.1', () => console.log('serving ' + root + ' on http://127.0.0.1:' + port))
