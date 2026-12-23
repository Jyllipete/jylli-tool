'use strict'
// Builds the website demo: node tools/web-demo/build.js "<website folder>"   (npm run web-demo -- "<website folder>")
// Writes <website>/demo/: the renderer (index.html, css/, js/, the assets it shows) plus demo-api.js, the fake PC.
const fs = require('fs'), path = require('path'), M = require('module')
const esbuild = require('esbuild')

const ROOT = path.join(__dirname, '..', '..')
const site = process.argv[2]
if (!site || !fs.existsSync(path.join(site, 'index.html'))) { console.error('usage: node tools/web-demo/build.js "<website folder with index.html>"'); process.exit(1) }
const OUT = path.join(path.resolve(site), 'demo')
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8')
const shim = f => path.join(__dirname, 'shims', f)

const apiKeys = [...new Set([read('preload.js'), read('preload-overlay.js')].flatMap(s => [...s.matchAll(/^\s{2}([A-Za-z0-9_]+):\s/gm)].map(m => m[1])))]

// the repo files the fixtures read at run time, preloaded into the in-memory disk
const main = read('main.js')
const retired = main.slice(main.indexOf('const RETIRED_TWEAKS = {'), main.indexOf('function retireFivemTweaks'))
const files = { 'main.js': retired + 'function retireFivemTweaks', 'test/fixtures/latency/energy-timer.xml': read('test/fixtures/latency/energy-timer.xml'), 'test/fixtures/devices/probe-desktop.json': read('test/fixtures/devices/probe-desktop.json') }
const virtualDir = dir => ['C:', 'JylliTool', ...path.relative(ROOT, dir).split(path.sep)].filter(Boolean).join('\\')

const SHIMS = { fs: 'fs.js', path: 'path.js', os: 'os.js', net: 'net.js', crypto: 'crypto.js', zlib: 'zlib.js', events: 'events.js' }
const node = { name: 'demo-node', setup (b) {
  b.onResolve({ filter: /^(node:)?[a-z_/]+$/ }, a => {
    const name = a.path.replace('node:', '')
    if (!M.builtinModules.includes(name)) return
    return SHIMS[name] ? { path: shim(SHIMS[name]) } : { path: name, namespace: 'empty' }
  })
  b.onLoad({ filter: /.*/, namespace: 'empty' }, () => ({ contents: 'module.exports = {}', loader: 'js' }))
  b.onLoad({ filter: /tools[\\/]list-tweaks\.js$/ }, () => ({ contents: 'module.exports = { entries: ' + JSON.stringify(require('../list-tweaks').entries) + ' }', loader: 'js' }))
  b.onLoad({ filter: /\.js$/ }, a => {
    const src = fs.readFileSync(a.path, 'utf8')
    if (!/\b__dirname\b/.test(src)) return
    return { contents: 'var __dirname = ' + JSON.stringify(virtualDir(path.dirname(a.path))) + ';\n' + src, loader: 'js' }
  })
} }

const preload = `const fs = require(${JSON.stringify(shim('fs.js'))})\n` +
  Object.entries(files).map(([rel, text]) => `fs.writeFileSync(${JSON.stringify('C:\\JylliTool\\' + rel.replace(/\//g, '\\'))}, ${JSON.stringify(text)})`).join('\n')

const copy = (rel, keep = () => true) => fs.cpSync(path.join(ROOT, rel), path.join(OUT, rel), { recursive: true, filter: src => fs.statSync(src).isDirectory() || keep(src) })

async function main_ () {
  fs.rmSync(OUT, { recursive: true, force: true })
  fs.mkdirSync(OUT, { recursive: true })
  const entry = path.join(OUT, '_entry.js')
  fs.writeFileSync(entry, `require('./_files.js')\nrequire(${JSON.stringify(path.join(__dirname, 'entry.js'))})\n`)
  fs.writeFileSync(path.join(OUT, '_files.js'), preload)
  await esbuild.build({ entryPoints: [entry], outfile: path.join(OUT, 'demo-api.js'), bundle: true, platform: 'browser', format: 'iife', target: 'es2022', minify: true, legalComments: 'none',
    define: { __API_KEYS__: JSON.stringify(apiKeys), global: 'globalThis' }, inject: [shim('globals.js')], plugins: [node], logLevel: 'warning' })
  // the sample data is written with a real first name: the public demo shows a neutral one
  const bundle = path.join(OUT, 'demo-api.js')
  fs.writeFileSync(bundle, fs.readFileSync(bundle, 'utf8').replace(/(Users(?:\\+|\/))Pete\b/g, '$1Pelaaja').replace(/\bPete J\b/g, 'Pelaaja'))
  fs.rmSync(entry); fs.rmSync(path.join(OUT, '_files.js'))

  copy('css'); copy('js')
  copy('assets/apps'); copy('assets/games'); copy('assets/fa')
  fs.copyFileSync(path.join(ROOT, 'assets', 'icon.png'), path.join(OUT, 'assets', 'icon.png'))
  fs.copyFileSync(path.join(ROOT, 'assets', 'transparent.png'), path.join(OUT, 'assets', 'transparent.png'))
  const html = read('index.html')
  const head = '<head>\n<meta name="robots" content="noindex">\n<script src="demo-api.js"></script>'
  if (!html.includes('<head>')) throw new Error('index.html has no <head>')
  // Chrome stops fetching ahead after a <meta> CSP, so the 200+ scripts would load one by one (30+ s on a real server).
  // The same policy goes out as a response header instead (<website>/_headers).
  const csp = /<meta http-equiv="Content-Security-Policy" content="([^"]+)">\r?\n?/.exec(html)
  if (!csp) throw new Error('index.html has no CSP meta')
  fs.writeFileSync(path.join(path.resolve(site), '_headers'), '# written by tools/web-demo/build.js\n/demo/*\n  Content-Security-Policy: ' + csp[1] + '\n')
  fs.writeFileSync(path.join(OUT, 'index.html'), html.replace(csp[0], '').replace('<head>', head))
  // the page loads the pure (UMD) lib/ modules itself: copy exactly the ones it names
  for (const [, rel] of html.matchAll(/(?:src|href)="((?!https?:|data:)[^"#?]+\.(?:js|css))"/g)) {
    const to = path.join(OUT, rel)
    if (rel === 'demo-api.js' || fs.existsSync(to)) continue
    fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(path.join(ROOT, rel), to)
  }

  let n = 0, size = 0
  const walk = d => fs.readdirSync(d, { withFileTypes: true }).forEach(e => e.isDirectory() ? walk(path.join(d, e.name)) : (n++, size += fs.statSync(path.join(d, e.name)).size))
  walk(OUT)
  console.log(`demo: ${n} files, ${(size / 1048576).toFixed(1)} MB, demo-api.js ${(fs.statSync(path.join(OUT, 'demo-api.js')).size / 1024).toFixed(0)} kB -> ${OUT}`)
}
main_().catch(e => { console.error(e.message || e); process.exit(1) })
