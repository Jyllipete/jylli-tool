'use strict'
// WCAG contrast guard for the design tokens: every text colour must clear AA on the surfaces it is used on, in both schemes.
// Reads css/tokens.css (dark = :root, light = :root[data-scheme="light"]); handles #hex and rgba() (composited over the surface).
const fs = require('fs')
const path = require('path')
const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'tokens.css'), 'utf8')

function block(selector) {
  const out = {}
  const re = new RegExp(selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\{([^}]*)\\}', 'g')
  let m
  while ((m = re.exec(css))) for (const d of m[1].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) out[d[1]] = d[2].trim()
  return out
}
const dark = block(':root')
const light = { ...dark, ...block(':root[data-scheme="light"]') }

function parse(v, vars, over) {
  v = String(v).trim()
  const ref = v.match(/^var\((--[\w-]+)\)$/)
  if (ref) return parse(vars[ref[1]], vars, over)
  let m = v.match(/^#([0-9a-f]{6})$/i)
  if (m) return [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16)).concat(1)
  m = v.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+))?\s*\)$/)
  if (m) return [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]]
  throw new Error('cannot parse colour: ' + v)
}
const over = (fg, bg) => [0, 1, 2].map(i => fg[i] * fg[3] + bg[i] * (1 - fg[3])).concat(1)
const lum = c => { const f = x => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]) }
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }

// [text token, min ratio, surfaces it appears on]
const SURFACES = ['--surface-0', '--surface-1', '--surface-2', '--surface-3']
const TEXT = [
  ['--c-text-primary', 4.5, SURFACES],
  ['--c-text-secondary', 4.5, SURFACES],
  ['--c-text-tertiary', 4.5, SURFACES],
  ['--c-accent-fg', 4.5, SURFACES],
  ['--c-success', 4.5, ['--surface-0', '--surface-1']],
  ['--c-warning', 4.5, ['--surface-0', '--surface-1']],
  ['--c-danger', 4.5, ['--surface-0', '--surface-1']],
  ['--c-info', 4.5, ['--surface-0', '--surface-1']],
  // 3D stage overlays (inspector, hints, assembly bar) sit on the always-dark stage in both schemes
  ['--twin-text', 4.5, ['--twin-bg-a', '--twin-bg-b']],
  ['--twin-text-dim', 4.5, ['--twin-bg-a', '--twin-bg-b']],
]

// accent: the bridge colour css/theme.css gives the pre-redesign layer (--c-accent) in each theme and scheme, with its --on-accent text.
// The new --j-* tokens are measured by tools/redesign/theme-lab.js (run with --verify below); this covers the old layer until Phase 6.
const TD = require('../js/theme-data.js')
const LAB = require('./redesign/theme-lab.js')
const mix = (hex, toward, pct) => { const a = parse(hex, {}), b = toward === 'white' ? [255, 255, 255] : [0, 0, 0]; return [0, 1, 2].map(i => a[i] * pct + b[i] * (1 - pct)).concat(1) }
const onFor = hex => (LAB.ratio('#0B0A14', hex) >= LAB.ratio('#FFFFFF', hex) ? '#0B0A14' : '#FFFFFF')
let fail = 0
for (const [name, vars, scheme] of [['dark', dark, 'dark'], ['light', light, 'light']]) {
  const accentToward = scheme === 'dark' ? ['white', 0.78] : ['black', 0.72]
  for (const [tok, min, surfs] of TEXT) {
    for (const s of surfs) {
      const bg = parse(vars[s], vars)
      let fg
      if (tok === '--c-accent-fg') fg = mix(vars['--c-accent'], accentToward[0], accentToward[1])
      else fg = over(parse(vars[tok], vars), bg)
      const r = ratio(fg, bg)
      if (r < min) { fail++; console.log(`✗ ${name}: ${tok} on ${s} = ${r.toFixed(2)} (< ${min})`) }
    }
  }
  for (const t of TD.themes) {
    const hex = t.legacy[scheme]
    const r = LAB.ratio(onFor(hex), hex)
    if (r < 4.5) { fail++; console.log(`✗ ${name}: --on-accent on the '${t.id}' bridge accent ${hex} = ${r.toFixed(2)}`) }
    const fgOn = ratio(parse(hex, vars), parse(vars['--surface-1'], vars))
    if (fgOn < 3) { fail++; console.log(`✗ ${name}: '${t.id}' bridge accent on surface-1 = ${fgOn.toFixed(2)} (< 3)`) }
  }
}
// glass: surfaces over the world must still clear AA for the text on them, even over the brightest thing the rig can put behind
// them (a bloomed fan ring or the case glass catching the light, sampled at roughly #B8B8C8). Each rule's own rgba() stops are read
// from css/glass.css, translucent ones composited over that backdrop, and the lightest result is the one tested.
const glass = fs.readFileSync(path.join(__dirname, '..', 'css', 'glass.css'), 'utf8')
const BRIGHT = [184, 184, 200, 1]
const GLASS_RULES = [
  ['body.world-on .j-card', 'cards'], ['body.world-on.q-cinematic .j-card', 'cards (cinematic)'], ['body.world-on .j-sidebar', 'sidebar'],
  ['body.world-on .j-titlebar', 'title bar'], ['#cmd-palette', 'palette'], ['.toast, .toast.ok, .toast.err, .toast.warn, .toast.info', 'toasts'], ['.jx-co', 'callouts'], ['#jx-chrono', 'timeline'],
]
for (const [sel, label] of GLASS_RULES) {
  const i = glass.indexOf('\n' + sel + ' {')
  if (i < 0) { fail++; console.log('✗ glass rule not found: ' + sel); continue }
  const body = glass.slice(i, glass.indexOf('}', i)), bg = body.match(/background:[^;]*/)
  if (!bg) { fail++; console.log('✗ glass: no background in ' + sel); continue }
  const stops = [...bg[0].matchAll(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+))?\s*\)/g)].map(m => [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]])
  if (!stops.length) { fail++; console.log('✗ glass: no colour stops in ' + sel); continue }
  const worst = stops.map(c => over(c, BRIGHT)).sort((p, q) => lum(q) - lum(p))[0]
  for (const tok of ['--c-text-primary', '--c-text-secondary', '--c-text-tertiary']) {
    const r = ratio(over(parse(dark[tok], dark), worst), worst)
    if (r < 4.5) { fail++; console.log('✗ glass ' + label + ': ' + tok + ' over a bright backdrop = ' + r.toFixed(2) + ' (< 4.5)') }
  }
}
if (fail) { console.error(`\ncontrast: ${fail} failing pair(s)`); process.exit(1) }
console.log('✔ contrast ok (dark + light)')
