'use strict'
// Theme lab: derives the whole token set of all 9 themes (dark + light) from the owner's palette decisions and MEASURES it.
//   node tools/redesign/theme-lab.js            writes docs/redesign/themes.json + docs/redesign/theme-report.md, exits 1 if any check fails
//   node tools/redesign/theme-lab.js --quiet    same, no table output
// One rule set for every theme. A theme changes colour and nothing else. No dependencies (OKLCH, WCAG and gamut mapping are done here).
// In Phase 2 the same derivation generates the shipped token CSS and tools/check-contrast.js reads themes.json, so the report and the app cannot drift.
const fs = require('fs')
const path = require('path')
const ROOT = path.join(__dirname, '..', '..')
const { RANGE } = require(path.join(ROOT, 'js', 'glass', 'range.js'))

// ───────────────────────────── colour maths ─────────────────────────────
const clamp = (x, a, b) => Math.min(b, Math.max(a, x))
const hexToRgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16))
const rgbToHex = c => '#' + c.map(v => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0')).join('').toUpperCase()
const toLin = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }
const fromLin = v => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055)
function rgbToOklab([r, g, b]) {
  const l = toLin(r), m = toLin(g), s = toLin(b)
  const l_ = Math.cbrt(0.4122214708 * l + 0.5363325363 * m + 0.0514459929 * s)
  const m_ = Math.cbrt(0.2119034982 * l + 0.6806995451 * m + 0.1073969566 * s)
  const s_ = Math.cbrt(0.0883024619 * l + 0.2817188376 * m + 0.6299787005 * s)
  return [0.2104542553 * l_ + 0.7936177850 * m_ - 0.0040720468 * s_, 1.9779984951 * l_ - 2.4285922050 * m_ + 0.4505937099 * s_, 0.0259040371 * l_ + 0.7827717662 * m_ - 0.8086757660 * s_]
}
function oklabToLin([L, a, b]) {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b, m_ = L - 0.1055613458 * a - 0.0638541728 * b, s_ = L - 0.0894841775 * a - 1.2914855480 * b
  const l = l_ ** 3, m = m_ ** 3, s = s_ ** 3
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s]
}
const hexToLch = h => { const [L, a, b] = rgbToOklab(hexToRgb(h)); return [L, Math.hypot(a, b), (Math.atan2(b, a) * 180 / Math.PI + 360) % 360] }
const inGamut = lin => lin.every(v => v >= -0.0005 && v <= 1.0005)
// OKLCH -> hex, reducing chroma (keeping lightness and hue) until it fits sRGB
function lchToHex(L, C, h) {
  L = clamp(L, 0, 1)
  const at = c => oklabToLin([L, c * Math.cos(h * Math.PI / 180), c * Math.sin(h * Math.PI / 180)])
  let lo = 0, hi = Math.max(0, C), lin = at(hi)
  if (!inGamut(lin)) { for (let i = 0; i < 24; i++) { const mid = (lo + hi) / 2; if (inGamut(at(mid))) lo = mid; else hi = mid } lin = at(lo) }
  return rgbToHex(lin.map(v => fromLin(clamp(v, 0, 1))))
}
const lum = hex => { const [r, g, b] = hexToRgb(hex).map(toLin); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }
const mix = (a, b, t) => { const x = hexToRgb(a), y = hexToRgb(b); return rgbToHex([0, 1, 2].map(i => x[i] * (1 - t) + y[i] * t)) }   // sRGB mix = what CSS alpha compositing does
const hueDist = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d }
const deltaE = (a, b) => { const x = rgbToOklab(hexToRgb(a)), y = rgbToOklab(hexToRgb(b)); return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]) }
const round = (x, n = 2) => Math.round(x * 10 ** n) / 10 ** n

// ───────────────────────────── the owner's palettes (decided, section 5 of the brief) ─────────────────────────────
// ramp 1 = darkest ... 7 = lightest. `given` = exact hex values at exact steps; the other steps are derived in OKLCH.
const THEMES = [
  { id: 'jylli', name: { en: 'Jylli', fi: 'Jylli' }, kind: 'brand', given: { 5: '#8B7CF6' }, fill: 'ramp', note: "today's brand violet (--c-accent #8B7CF6, on-accent #0B0A14)" },
  { id: 'fern', name: { en: 'Fern', fi: 'Saniainen' }, kind: 'ramp', given: { 1: '#1B3515', 2: '#28541D', 3: '#3C732F', 4: '#57914A', 5: '#79AF6E', 6: '#A2CB99', 7: '#D3E6CF' }, fill: 'ramp' },
  { id: 'mauve', name: { en: 'Mauve', fi: 'Malva' }, kind: 'ramp', given: { 1: '#3E2337', 2: '#623656', 3: '#854E75', 4: '#A56A94', 5: '#C28AB1', 6: '#DBAECD', 7: '#EDD9E6' }, fill: 'ramp' },
  { id: 'ultramarine', name: { en: 'Ultramarine', fi: 'Ultramariini' }, kind: 'ramp', given: { 1: '#162960', 2: '#203D99', 3: '#3157CA', 4: '#4A76F0', 5: '#729AFC', 6: '#A0BDFE', 7: '#D2E0FE' }, fill: 'ramp' },
  { id: 'fog', name: { en: 'Fog', fi: 'Sumu' }, kind: 'gradient', given: { 7: '#EEF1F6', 5: '#A9B4C6' }, fill: 'ink', gradient: ['#EEF1F6', '#A9B4C6'], neutral: { dark: { c: 0.006, dL: 0 }, light: { c: 0.005, dL: 0.015 } }, note: 'light, cool, paper-like; kept apart from Dusk (owner, 2026-12-08)' },
  { id: 'apricot', name: { en: 'Apricot', fi: 'Aprikoosi' }, kind: 'gradient', given: { 7: '#FFE3CC', 5: '#EE7D52' }, fill: 'ink-on-brand', gradient: ['#FFE3CC', '#EE7D52'] },
  { id: 'moss', name: { en: 'Moss', fi: 'Sammal' }, kind: 'gradient', given: { 7: '#E3E9D6', 3: '#5F7A52' }, fill: 'ramp', gradient: ['#E3E9D6', '#5F7A52'] },
  { id: 'dusk', name: { en: 'Dusk', fi: 'Hämärä' }, kind: 'gradient', given: { 5: '#8D99AE', 1: '#23253A' }, fill: 'ink', gradient: ['#8D99AE', '#23253A'], neutral: { dark: { c: 0.026, dL: 0.04 }, light: { c: 0.02, dL: -0.035 } }, note: 'deep indigo slate; kept apart from Fog (owner, 2026-12-08)' },
  // Liquid Glass: the one theme that also changes the layout (css/lg-*.css, js/glass/). Its surfaces are translucent; the
  // tokens below are what they look like over the worst backdrop pixel js/glass/range.js allows, so every check holds.
  { id: 'glass', name: { en: 'Liquid Glass', fi: 'Liquid Glass' }, kind: 'brand', material: 'glass', given: { 5: '#41A8FF' }, fill: 'ramp', neutral: { dark: { c: 0.004, dL: 0 }, light: { c: 0.003, dL: 0 } } },
]

// status colours today (css/tokens.css): dark text-on-dark shades and the darker light-scheme shades
const STATUS = {
  dark: { ok: '#3DD68C', warn: '#F5A524', danger: '#F2555A', info: '#4C9EFF' },
  light: { ok: '#137333', warn: '#A34A08', danger: '#C62222', info: '#2563EB' },
}
const HUE_MIN = 28            // minimum OKLCH hue distance between an accent and a status colour (when both are chromatic)
const HUE_SHIFT_MAX = 35      // a status colour may move at most this far to get out of the way (it must keep its meaning)
const CHROMATIC = 0.035       // below this chroma a colour counts as neutral (no hue collision possible)

// shared neutral lightness scale: identical in every theme, only hue and a hint of chroma change (this is what keeps one design language)
const NEUTRAL = {
  dark: { bg: 0.150, layer: 0.180, card: 0.208, raised: 0.246, hover: 0.275, line: 0.300, lineStrong: 0.470, t1: 0.955, t2: 0.815, t3: 0.700 },
  light: { bg: 0.955, layer: 0.975, card: 0.995, raised: 0.945, hover: 0.925, line: 0.905, lineStrong: 0.640, t1: 0.200, t2: 0.380, t3: 0.470 },
}
const NEUTRAL_CHROMA_MAX = { dark: 0.012, light: 0.008 }
const NEUTRAL_CHROMA_MIN = 0.004

// ───────────────────────────── ramps ─────────────────────────────
const REF = ['fern', 'mauve', 'ultramarine'].map(id => THEMES.find(t => t.id === id).given)
const refLch = REF.map(g => [1, 2, 3, 4, 5, 6, 7].map(i => hexToLch(g[i])))
const canonL = [0, 1, 2, 3, 4, 5, 6].map(k => refLch.reduce((s, r) => s + r[k][0], 0) / REF.length)   // average lightness of the three given ramps per step
const canonCP = [0, 1, 2, 3, 4, 5, 6].map(k => refLch.reduce((s, r) => s + r[k][1] / Math.max(...r.map(x => x[1])), 0) / REF.length)   // chroma profile (0..1) per step

function buildRamp(t) {
  const idx = Object.keys(t.given).map(Number).sort((a, b) => a - b)
  if (idx.length === 7) return [1, 2, 3, 4, 5, 6, 7].map(i => t.given[i])
  const g = idx.map(i => ({ i, lch: hexToLch(t.given[i]) }))
  // lightness: exact at given steps, linear in step between two givens, the shared canonical curve (shifted to stay monotonic) outside
  const L = new Array(7)
  for (let i = 1; i <= 7; i++) {
    const exact = g.find(x => x.i === i)
    if (exact) { L[i - 1] = exact.lch[0]; continue }
    const lo = [...g].reverse().find(x => x.i < i), hi = g.find(x => x.i > i)
    if (lo && hi) L[i - 1] = lo.lch[0] + (hi.lch[0] - lo.lch[0]) * (i - lo.i) / (hi.i - lo.i)
    else { const near = lo || hi; L[i - 1] = near.lch[0] + (canonL[i - 1] - canonL[near.i - 1]) }
  }
  // hue: nearest given (interpolated on the shortest arc between two givens); chroma: shared profile scaled to the givens
  const scale = g.reduce((s, x) => s + x.lch[1] / Math.max(canonCP[x.i - 1], 0.15), 0) / g.length
  const hueAt = i => {
    const lo = [...g].reverse().find(x => x.i <= i), hi = g.find(x => x.i >= i)
    if (lo && hi && lo.i !== hi.i) { let d = hi.lch[2] - lo.lch[2]; if (d > 180) d -= 360; if (d < -180) d += 360; return (lo.lch[2] + d * (i - lo.i) / (hi.i - lo.i) + 360) % 360 }
    return (lo || hi).lch[2]
  }
  return [1, 2, 3, 4, 5, 6, 7].map(i => {
    const exact = g.find(x => x.i === i)
    if (exact) return t.given[i]
    return lchToHex(L[i - 1], Math.max(0.006, scale * canonCP[i - 1]), hueAt(i))
  })
}
// colour on the ramp at an arbitrary lightness (chroma and hue interpolated between the steps)
function rampAt(ramp, L) {
  const lch = ramp.map(hexToLch)
  if (L <= lch[0][0]) return lchToHex(L, lch[0][1], lch[0][2])
  if (L >= lch[6][0]) return lchToHex(L, lch[6][1], lch[6][2])
  for (let k = 0; k < 6; k++) if (L >= lch[k][0] && L <= lch[k + 1][0]) {
    const t = (L - lch[k][0]) / (lch[k + 1][0] - lch[k][0]); let dh = lch[k + 1][2] - lch[k][2]; if (dh > 180) dh -= 360; if (dh < -180) dh += 360
    return lchToHex(L, lch[k][1] + (lch[k + 1][1] - lch[k][1]) * t, (lch[k][2] + dh * t + 360) % 360)
  }
}

// ───────────────────────────── Liquid Glass ─────────────────────────────
// What each translucent layer looks like over the worst allowed backdrop pixel (brightest in dark, darkest in light).
function glassSurfaces(mode) {
  const R = RANGE[mode], tint = rgbToHex(R.tint), back = rgbToHex([R.bound, R.bound, R.bound])
  const win = mix(back, tint, R.win), on = ([hex, a]) => mix(win, hex, a)
  return { bg: mix(win, '#000000', mode === 'dark' ? 0.18 : 0.03), layer: win, card: on(R.card), raised: on(R.raised), hover: on(R.hover), sunken: on(R.sunken), line: on(R.line) }
}
// The translucent values the main window uses while the theme is on (<html data-glass>); each is one of the composites above.
function glassCss(results, mode) {
  const R = RANGE[mode], m = results.glass.modes[mode]
  const rgba = (hex, a) => `rgba(${hexToRgb(hex).join(',')},${a})`
  const tint = rgbToHex(R.tint)
  const v = ['card', 'raised', 'hover', 'sunken', 'line'].map(n => `--j-${n}: ${rgba(...R[n])};`)
  v.push(`--j-accent-soft: ${rgba(m.tokens.accent, R.soft)};`)
  for (const [st, o] of Object.entries(m.status)) v.push(`--j-${st}-soft: ${rgba(o.text, mode === 'dark' ? 0.14 : 0.10)};`)
  v.push(`--lg-win: ${rgba(tint, R.win)};`, `--lg-float: ${rgba(tint, R.float)};`, `--lg-solid: ${m.tokens.layer};`)
  return v.map(x => '  ' + x).join('\n')
}

// ───────────────────────────── one theme, one mode ─────────────────────────────
const INK_L = { dark: 0.14, light: 0.14 }   // text on a light accent fill
function derive(t, ramp, mode) {
  const N = NEUTRAL[mode], dark = mode === 'dark'
  const rl = ramp.map(hexToLch)
  const hueN = dark ? rl[0][2] : rl[6][2]
  const o = (t.neutral && t.neutral[mode]) || {}   // per-theme neutral override (Fog and Dusk only: the owner keeps both, so they must measure apart)
  const cN = o.c !== undefined ? o.c : clamp((dark ? rl[0][1] : rl[6][1]) * (dark ? 0.22 : 0.16), NEUTRAL_CHROMA_MIN, NEUTRAL_CHROMA_MAX[mode])
  const neutral = L => lchToHex(clamp(L + (o.dL || 0), 0, 0.998), cN, hueN)
  const k = {}
  for (const n of ['bg', 'layer', 'card', 'raised', 'hover']) k[n] = neutral(N[n])
  k.sunken = neutral(dark ? 0.125 : 0.930)
  k.line = neutral(N.line); k.lineStrong = neutral(N.lineStrong)
  if (t.material === 'glass') Object.assign(k, glassSurfaces(mode))
  const surfaces = [k.bg, k.layer, k.card, k.raised, k.sunken]
  if (t.material === 'glass') surfaces.push(k.hover)   // the brightest thing text can sit on
  // text: start from the shared scale and move until every surface passes (so one rule holds for every theme)
  const fitText = (L0, min) => { let L = L0; for (let i = 0; i < 60; i++) { const c = neutral(L); if (surfaces.every(s => ratio(c, s) >= min)) return c; L += dark ? 0.01 : -0.01 } return neutral(L) }
  k.t1 = fitText(N.t1, 9); k.t2 = fitText(N.t2, 5.5); k.t3 = fitText(N.t3, 4.6)
  k.lineStrong = (() => { let L = N.lineStrong; for (let i = 0; i < 60; i++) { const c = neutral(L); if (ratio(c, k.card) >= 3.05 && ratio(c, k.bg) >= 3.05) return c; L += dark ? 0.01 : -0.01 } return neutral(L) })()

  // accent fill + the text that sits on it
  const white = lchToHex(0.995, cN * 0.5, hueN), ink = lchToHex(INK_L[mode], cN * 1.5, hueN)
  const stepsIdx = [0, 1, 2, 3, 4, 5, 6]
  let fill, onAccent
  if (t.fill === 'ink') {          // Fog, Dusk: the main button is ink, not colour
    fill = dark ? ramp[6] : ramp[0]; onAccent = dark ? ink : white
    if (!dark) fill = mix(ramp[0], ink, 0.0)
  } else if (t.fill === 'ink-on-brand') {   // Apricot: dark text on the brand step in both modes
    fill = ramp[4]; onAccent = ink
  } else if (dark) {               // dark mode: the darkest step that carries ink text >= 4.5 and stands 3:1 off the card
    const pick = stepsIdx.find(i => ratio(ink, ramp[i]) >= 4.5 && ratio(ramp[i], k.card) >= 3) ?? 4
    fill = ramp[pick]; onAccent = ink
  } else {                         // light mode: the lightest step that carries white text >= 4.5
    const pick = [...stepsIdx].reverse().find(i => i <= 5 && ratio(white, ramp[i]) >= 4.5) ?? 2
    fill = ramp[pick]; onAccent = white
  }
  const fillL = hexToLch(fill)[0]
  const step = d => { const c = hexToLch(fill); return lchToHex(c[0] + d, c[1], c[2]) }
  k.accent = fill; k.onAccent = onAccent
  // hover and pressed: move the fill, but never so far that the text on it drops under 4.5:1
  const fitFill = d => { for (let x = d; Math.abs(x) > 0.0005; x *= 0.8) { const c = step(x); if (ratio(onAccent, c) >= 4.55) return c } return fill }
  k.accentHover = dark ? fitFill(t.fill === 'ink' ? -0.04 : 0.035) : fitFill(-0.035)
  k.accentPress = dark ? fitFill(t.fill === 'ink' ? -0.08 : -0.03) : fitFill(-0.07)
  // accent as text and the soft accent background
  k.accentSoft = mix(k.card, fill, dark ? 0.16 : 0.12)
  const textOn = [...surfaces, k.accentSoft, mix(k.raised, fill, dark ? 0.16 : 0.12)]
  const wantL = hexToLch(ramp[dark ? 4 : 2])[0]       // step 5 in dark, step 3 in light (the owner's reading of the palettes)
  let accentText = null
  const dir = dark ? 0.004 : -0.004
  for (let L = wantL, n = 0; n < 220; L += dir, n++) { const c = rampAt(ramp, L); if (textOn.every(s => ratio(c, s) >= 4.55)) { accentText = c; break } }
  k.accentText = accentText
  // focus ring + selection indicator: >= 3:1 against every surface they touch
  const need3 = [...surfaces, k.accentSoft]
  const find3 = (L0) => { for (let L = L0, n = 0; n < 220; L += dir, n++) { const c = rampAt(ramp, L); if (need3.every(s => ratio(c, s) >= 3.05)) return c } return null }
  k.focus = accentText
  k.select = t.fill === 'ink' ? (dark ? ramp[4] : ramp[0]) : ((t.material === 'glass' ? surfaces : [k.card, k.layer]).every(x => ratio(fill, x) >= 3.05) ? fill : find3(fillL))
  if (t.fill === 'ink' && need3.some(s => ratio(k.select, s) < 3.05)) k.select = find3(hexToLch(k.select)[0])
  // charts: accent, the accent shifted along its lightness, a neutral
  const c1 = accentText, l1 = hexToLch(c1)
  const alt = lchToHex(l1[0] + (dark ? -0.17 : 0.17), l1[1], (l1[2] + 38) % 360)
  k.chart1 = c1; k.chart2 = alt; k.chart3 = k.t3
  for (const key of ['chart2']) { let c = k[key]; for (let i = 0; i < 40 && ratio(c, k.card) < 3.05; i++) { const x = hexToLch(c); c = lchToHex(x[0] + (dark ? 0.01 : -0.01), x[1], x[2]) } k[key] = c }
  // chart 3 is a neutral: the neutral lightness that is 3:1 off the card and furthest (OKLab) from the two accent series
  { let best = null; for (let L = dark ? 0.55 : 0.30, n = 0; n < 45; L += dark ? 0.01 : 0.01, n++) { const c = neutral(L); if (ratio(c, k.card) < 3.05) continue; const e = Math.min(deltaE(c, k.chart1), deltaE(c, k.chart2)); if (!best || e > best.e) best = { c, e } } if (best) k.chart3 = best.c }
  // theme gradient: DECORATIVE (the owner's stops in light mode, a deep version in dark): never behind text.
  // gradientText: the text-safe version (banners, first launch, Home header) with the text colour that sits on it.
  k.gradFrom = t.kind === 'gradient' ? (dark ? ramp[0] : t.gradient[0]) : (dark ? ramp[0] : ramp[5])
  k.gradTo = t.kind === 'gradient' ? (dark ? rampAt(ramp, hexToLch(ramp[2])[0]) : t.gradient[1]) : (dark ? ramp[2] : ramp[6])
  let tA = dark ? ramp[0] : ramp[5], tB = dark ? ramp[2] : ramp[6]
  const tText = dark ? white : k.t1
  for (let i = 0; i < 60; i++) { if ([tA, tB, mix(tA, tB, 0.5)].every(c => ratio(tText, c) >= 4.55)) break; const x = hexToLch(tB), y = hexToLch(tA); tB = lchToHex(x[0] + (dark ? -0.008 : 0.008), x[1], x[2]); tA = lchToHex(y[0] + (dark ? -0.004 : 0.004), y[1], y[2]) }
  k.gradTextFrom = tA; k.gradTextTo = tB; k.onGradient = tText
  return { tokens: k, surfaces, textOn, fillText: onAccent, white, ink }
}

// ───────────────────────────── status colours, per theme and mode ─────────────────────────────
function statusFor(t, mode, tokens) {
  const dark = mode === 'dark'
  const accents = [hexToLch(tokens.select), hexToLch(tokens.accent)].filter(x => x[1] >= CHROMATIC)   // what a user reads as "the accent"
  const surf = [tokens.bg, tokens.layer, tokens.card, tokens.raised, tokens.sunken]
  const dist = h => accents.length ? Math.min(...accents.map(a => hueDist(a[2], h))) : 360
  const pickWhite = tokens.white, pickInk = tokens.ink
  const out = {}
  for (const [name, base] of Object.entries(STATUS[mode])) {
    let [L, C, h0] = hexToLch(base), h = h0, shifted = 0
    if (dist(h0) < HUE_MIN) {
      // the smallest hue move (either way) that clears the accent; if the cap is not enough, the best one inside the cap
      let found = false
      for (let s = 1; s <= HUE_SHIFT_MAX && !found; s++) for (const sign of [1, -1]) { const cand = (h0 + sign * s + 360) % 360; if (dist(cand) >= HUE_MIN + 0.5) { h = cand; shifted = sign * s; found = true; break } }
      if (!found) { let bd = dist(h0); for (let s = 1; s <= HUE_SHIFT_MAX; s++) for (const sign of [1, -1]) { const cand = (h0 + sign * s + 360) % 360; if (dist(cand) > bd) { bd = dist(cand); h = cand; shifted = sign * s } } }
    }
    const tint = hex => mix(tokens.card, hex, dark ? 0.14 : 0.10)
    let hex = lchToHex(L, C, h)
    for (let i = 0; i < 80 && (surf.some(s => ratio(hex, s) < 4.55) || ratio(hex, tint(hex)) < 4.55); i++) { L += dark ? 0.008 : -0.008; hex = lchToHex(L, C, h) }
    // status fill (a danger button): dark = a mid shade with ink text, light = the text shade with white text
    let fl = dark ? Math.min(L, 0.70) : L, fill = lchToHex(fl, C, h), onFill = null
    for (let i = 0; i < 80; i++) { const w = ratio(pickWhite, fill), k = ratio(pickInk, fill); if (Math.max(w, k) >= 4.55) { onFill = w >= k ? pickWhite : pickInk; break } fl += dark ? 0.01 : -0.01; fill = lchToHex(fl, C, h) }
    out[name] = { text: hex, soft: tint(hex), fill, onFill, shiftDeg: shifted, hue: round(hexToLch(hex)[2], 0) }
  }
  return out
}

// ───────────────────────────── run + checks ─────────────────────────────
function build() {
  const results = {}, checks = []
  const check = (theme, mode, name, fg, bg, min, kind = 'text') => { const r = ratio(fg, bg); checks.push({ theme, mode, name, fg, bg, min, ratio: round(r, 2), pass: r >= min, kind }) }
  for (const t of THEMES) {
    const ramp = buildRamp(t)
    const th = { id: t.id, name: t.name, kind: t.kind, note: t.note || null, ramp, given: t.given, modes: {} }
    for (const mode of ['dark', 'light']) {
      const d = derive(t, ramp, mode), k = d.tokens
      k.ink = d.ink; k.white = d.white
      const st = statusFor(t, mode, k)
      th.modes[mode] = { tokens: k, status: st }
      const T = t.id, M = mode
      for (const [n, s] of [['bg', k.bg], ['layer', k.layer], ['card', k.card], ['raised', k.raised], ['sunken', k.sunken]]) {
        check(T, M, `text1 on ${n}`, k.t1, s, 7); check(T, M, `text2 on ${n}`, k.t2, s, 4.5); check(T, M, `text3 on ${n}`, k.t3, s, 4.5)
        check(T, M, `accent text on ${n}`, k.accentText, s, 4.5)
      }
      for (const n of ['text2', 'text3']) check(T, M, `${n} on hover`, k[n === 'text2' ? 't2' : 't3'], k.hover, 4.5)
      check(T, M, 'accent text on accent soft', k.accentText, k.accentSoft, 4.5)
      check(T, M, 'on-accent on accent', k.onAccent, k.accent, 4.5); check(T, M, 'on-accent on accent (hover)', k.onAccent, k.accentHover, 4.5); check(T, M, 'on-accent on accent (pressed)', k.onAccent, k.accentPress, 4.5)
      for (const s of [k.bg, k.layer, k.card, k.raised]) { check(T, M, 'focus ring on ' + s, k.focus, s, 3, 'ui'); check(T, M, 'selection on ' + s, k.select, s, 3, 'ui') }
      check(T, M, 'input border on card', k.lineStrong, k.card, 3, 'ui'); check(T, M, 'input border on bg', k.lineStrong, k.bg, 3, 'ui')
      for (const c of ['chart1', 'chart2', 'chart3']) check(T, M, c + ' on card', k[c], k.card, 3, 'ui')
      for (const [a, b] of [['chart1', 'chart2'], ['chart1', 'chart3'], ['chart2', 'chart3']]) { const e = deltaE(k[a], k[b]); checks.push({ theme: T, mode: M, name: `${a} vs ${b} distinct`, ratio: round(e, 3), min: 0.08, pass: e >= 0.08, kind: 'distinct' }) }
      { const e = deltaE(k.accent, st.danger.fill); checks.push({ theme: T, mode: M, name: 'accent fill vs danger fill distinct', ratio: round(e, 3), min: 0.10, pass: e >= 0.10, kind: 'distinct' }) }
      for (const [name, v] of Object.entries(st)) {
        for (const [n, s] of [['bg', k.bg], ['layer', k.layer], ['card', k.card], ['raised', k.raised]]) check(T, M, `${name} text on ${n}`, v.text, s, 4.5)
        check(T, M, `${name} text on its tint`, v.text, v.soft, 4.5); check(T, M, `on-${name} on ${name} fill`, v.onFill, v.fill, 4.5)
      }
      for (const [n, s] of [['from', k.gradTextFrom], ['to', k.gradTextTo], ['mid', mix(k.gradTextFrom, k.gradTextTo, 0.5)]]) check(T, M, `gradient text on ${n}`, k.onGradient, s, 4.5)
      if (t.material === 'glass') {
        // floating glass (dock, open rail, menus, dialogs) sits over anything, black or white
        const R = RANGE[M], tint = rgbToHex(R.tint)
        for (const [bn, b] of [['black', '#000000'], ['white', '#FFFFFF']]) {
          const s = mix(b, tint, R.float)
          check(T, M, `text1 on float over ${bn}`, k.t1, s, 7); check(T, M, `text2 on float over ${bn}`, k.t2, s, 4.5)
        }
      }
      // hue distance accent <-> status, only for chromatic accents
      const acc = [hexToLch(k.select), hexToLch(k.accent)].filter(x => x[1] >= CHROMATIC)
      for (const [name, v] of Object.entries(st)) {
        const sh = hexToLch(v.text), sf = hexToLch(v.fill)
        const dmin = acc.length ? Math.min(...acc.map(a => Math.min(hueDist(a[2], sh[2]), hueDist(a[2], sf[2])))) : 360
        checks.push({ theme: T, mode: M, name: `hue distance accent ↔ ${name}`, ratio: round(Math.min(dmin, 360), 0), min: HUE_MIN, pass: dmin >= HUE_MIN || sh[1] < CHROMATIC, kind: 'hue', shift: v.shiftDeg })
        checks.push({ theme: T, mode: M, name: `status shift ${name} within cap`, ratio: Math.abs(v.shiftDeg), min: 0, max: HUE_SHIFT_MAX, pass: Math.abs(v.shiftDeg) <= HUE_SHIFT_MAX, kind: 'shift' })
      }
    }
    results[t.id] = th
  }
  // Fog and Dusk stay two themes (owner, 2026-12-08), so their surfaces must look different: OKLab ΔE >= 0.04 on bg, layer and card.
  for (const mode of ['dark', 'light']) for (const n of ['bg', 'layer', 'card']) {
    const e = deltaE(results.fog.modes[mode].tokens[n], results.dusk.modes[mode].tokens[n])
    checks.push({ theme: 'fog+dusk', mode, name: `Fog vs Dusk ${n} distinct`, ratio: round(e, 3), min: 0.04, pass: e >= 0.04, kind: 'distinct' })
  }
  return { results, checks }
}

function report({ results, checks }) {
  const L = []
  const fails = checks.filter(c => !c.pass)
  L.push('# Theme report (generated)', '', `Generated by \`tools/redesign/theme-lab.js\` on ${new Date().toISOString().slice(0, 10)}. Do not edit by hand: run \`node tools/redesign/theme-lab.js\`.`, '',
    `**${checks.length} checks, ${fails.length} failing.** Text pairs need AA (4.5:1; body text 1 needs 7:1), UI parts 3:1, an accent and a status colour need at least ${HUE_MIN}° of OKLCH hue between them when both are chromatic (a status colour may shift at most ${HUE_SHIFT_MAX}°).`, '')
  if (fails.length) { L.push('## Failing checks', '', '| Theme | Mode | Check | Ratio | Needs |', '|---|---|---|---|---|'); for (const f of fails) L.push(`| ${f.theme} | ${f.mode} | ${f.name} | ${f.ratio} | ${f.max !== undefined ? '≤ ' + f.max : '≥ ' + f.min} |`); L.push('') }
  L.push('## Ramps (1 darkest, 7 lightest; given values are exact, others are derived in OKLCH)', '', '| Theme | ' + [1, 2, 3, 4, 5, 6, 7].join(' | ') + ' |', '|---|' + '---|'.repeat(7))
  for (const t of THEMES) { const th = results[t.id]; L.push(`| ${t.name.en} | ` + th.ramp.map((h, i) => (th.given[i + 1] ? '**' + h + '**' : h)).join(' | ') + ' |') }
  L.push('', '## Tokens', '')
  const keys = ['bg', 'layer', 'card', 'raised', 'line', 'lineStrong', 't1', 't2', 't3', 'accent', 'onAccent', 'accentHover', 'accentPress', 'accentText', 'accentSoft', 'focus', 'select', 'chart1', 'chart2', 'chart3', 'gradFrom', 'gradTo', 'gradTextFrom', 'gradTextTo', 'onGradient']
  for (const mode of ['dark', 'light']) {
    L.push(`### ${mode}`, '', '| Token | ' + THEMES.map(t => t.name.en).join(' | ') + ' |', '|---|' + '---|'.repeat(THEMES.length))
    for (const k of keys) L.push(`| ${k} | ` + THEMES.map(t => results[t.id].modes[mode].tokens[k]).join(' | ') + ' |')
    for (const s of ['ok', 'warn', 'danger', 'info']) L.push(`| status ${s} (shift) | ` + THEMES.map(t => { const v = results[t.id].modes[mode].status[s]; return v.text + (v.shiftDeg ? ` (${v.shiftDeg > 0 ? '+' : ''}${v.shiftDeg}°)` : '') }).join(' | ') + ' |')
    L.push('')
  }
  L.push('## Contrast: worst ratio per theme and mode', '', '| Theme | Mode | Text on surfaces (min) | Accent text (min) | On-accent (min) | UI parts (min) | Status text (min) | Gradient text (min) |', '|---|---|---|---|---|---|---|---|')
  const worst = (T, M, re) => Math.min(...checks.filter(c => c.theme === T && c.mode === M && re.test(c.name)).map(c => c.ratio))
  for (const t of THEMES) for (const m of ['dark', 'light']) L.push(`| ${t.name.en} | ${m} | ${worst(t.id, m, /^text[123] on/)} | ${worst(t.id, m, /^accent text/)} | ${worst(t.id, m, /^on-accent/)} | ${worst(t.id, m, /^(focus|selection|input border)/)} | ${worst(t.id, m, /text on (bg|layer|card|raised|its tint)$/.test.bind(/(?:)/) ? /^(ok|warn|danger|info) text/ : /x/)} | ${worst(t.id, m, /^gradient text/)} |`)
  L.push('', '## Hue distance, accent ↔ status (degrees; "shift" = how far the status colour was moved for this theme)', '', '| Theme | Mode | ok | warn | danger | info |', '|---|---|---|---|---|---|')
  for (const t of THEMES) for (const m of ['dark', 'light']) {
    const cell = s => { const c = checks.find(x => x.theme === t.id && x.mode === m && x.name === `hue distance accent ↔ ${s}`); return c.ratio >= 360 ? 'neutral accent' : `${c.ratio}°${c.shift ? ` (shift ${c.shift > 0 ? '+' : ''}${c.shift}°)` : ''}` }
    L.push(`| ${t.name.en} | ${m} | ${cell('ok')} | ${cell('warn')} | ${cell('danger')} | ${cell('info')} |`)
  }
  return L.join('\n') + '\n'
}

// The shipped theme layer.
// css/theme.css: one block per theme and scheme, every token as --j-<name>, plus a bridge that feeds the pre-redesign layer
// (--c-accent, --c-accent-rgb, --c-accent-fg) so pages that are not migrated yet follow the theme. The bridge goes in Phase 6.
// js/theme-data.js: ids, names, swatches and the old-id aliases, for every window (secondary windows load no lib/ code).
const kebab = k => k.replace(/[A-Z]/g, c => '-' + c.toLowerCase())
function emitCss(results) {
  const block = (id, mode) => {
    const m = results[id].modes[mode], v = []
    for (const [k, val] of Object.entries(m.tokens)) v.push(`--j-${kebab(k)}: ${val};`)
    for (const [st, o] of Object.entries(m.status)) v.push(`--j-${st}: ${o.text};`, `--j-${st}-soft: ${o.soft};`, `--j-${st}-fill: ${o.fill};`, `--j-on-${st}: ${o.onFill};`)
    const legacy = m.tokens.select
    const onLegacy = ratio('#0B0A14', legacy) >= ratio('#FFFFFF', legacy) ? '#0B0A14' : '#FFFFFF'
    // legacy neutrals and status names, mapped onto the new tokens so pages not migrated yet follow the theme (Phase 6 deletes these)
    const rgb = h => hexToRgb(h).join(',')
    v.push('--surface-0: var(--j-layer);', '--surface-1: var(--j-card);', '--surface-2: var(--j-raised);', '--surface-3: var(--j-hover);', '--surface-sunken: var(--j-sunken);',
      '--c-bg-base: var(--j-layer);', '--c-bg-elevated: var(--j-card);', '--c-bg-raised: var(--j-raised);', '--c-bg-card: var(--j-card);', '--c-bg-deep: var(--j-sunken);', '--c-bg-hover: var(--j-hover);', `--bg-rgb: ${rgb(m.tokens.layer)};`,
      '--c-text-primary: var(--j-t1);', '--c-text-secondary: var(--j-t2);', '--c-text-tertiary: var(--j-t3);', '--c-text-muted: var(--j-t3);',
      '--hairline: var(--j-line);', '--hairline-strong: var(--j-line-strong);', '--c-border-subtle: var(--j-line);', '--c-border-default: var(--j-line);', '--c-border-strong: var(--j-line-strong);',
      '--c-accent-muted: var(--j-accent-soft);')
    for (const [old, st] of [['success', 'ok'], ['warning', 'warn'], ['danger', 'danger'], ['info', 'info']]) v.push(`--c-${old}: var(--j-${st});`, `--c-${old}-muted: var(--j-${st}-soft);`, `--c-${old}-rgb: ${rgb(m.status[st].text)};`)
    v.push(`--c-accent: ${legacy};`, `--c-accent-rgb: ${hexToRgb(legacy).join(',')};`, `--c-accent-fg: ${m.tokens.accentText};`, `--on-accent: ${onLegacy};`)
    return v.map(x => '  ' + x).join('\n')
  }
  const out = ['/* GENERATED by tools/redesign/theme-lab.js from the owner\'s palettes. Do not edit: change the lab and run `node tools/redesign/theme-lab.js`.',
    ' * 9 themes x dark/light. <html data-theme> picks the theme, <html data-scheme> the scheme (js/theme-sync.js sets both). A theme changes colour; Liquid Glass also changes layout (css/lg-*.css).',
    ' * The --c-accent* lines are a bridge for pages not migrated yet; they go with the old layer in Phase 6. */']
  out.push(':root {\n' + block('jylli', 'dark') + '\n}', ':root[data-scheme="light"] {\n' + block('jylli', 'light') + '\n}')
  for (const id of Object.keys(results)) {
    if (id === 'jylli') continue
    out.push(`:root[data-theme="${id}"] {\n` + block(id, 'dark') + '\n}', `:root[data-theme="${id}"][data-scheme="light"] {\n` + block(id, 'light') + '\n}')
  }
  // the main window only (js/glass/core.js sets data-glass): the same surfaces, translucent
  out.push(':root[data-theme="glass"][data-glass] {\n' + glassCss(results, 'dark') + '\n}', ':root[data-theme="glass"][data-glass][data-scheme="light"] {\n' + glassCss(results, 'light') + '\n}')
  return out.join('\n') + '\n'
}
function emitJs(results) {
  const SC = require(path.join(ROOT, 'lib', 'settings', 'schema.js'))
  const data = {
    ids: Object.keys(results), aliases: SC.THEME_ALIASES || {},
    themes: Object.values(results).map(t => ({ id: t.id, name: t.name, swatch: { dark: t.modes.dark.tokens.accent, light: t.modes.light.tokens.accent }, legacy: { dark: t.modes.dark.tokens.select, light: t.modes.light.tokens.select }, bg: { dark: t.modes.dark.tokens.bg, light: t.modes.light.tokens.bg } })),
  }
  return '// GENERATED by tools/redesign/theme-lab.js. Do not edit. Theme ids, names, swatches and old-id aliases for every window.\n'
    + ';(function (root) {\n  const D = ' + JSON.stringify(data) + '\n  if (typeof module !== \'undefined\' && module.exports) module.exports = D\n  else root.JylliThemeData = D\n})(typeof window !== \'undefined\' ? window : globalThis)\n'
}

function main() {
  const out = build()
  const quiet = process.argv.includes('--quiet')
  const json = { generated: new Date().toISOString().slice(0, 10), hueMin: HUE_MIN, hueShiftMax: HUE_SHIFT_MAX, neutral: NEUTRAL, themes: out.results }
  if (!process.argv.includes('--verify')) {   // a check run must not touch the tree (the reports carry today's date)
    fs.mkdirSync(path.join(ROOT, 'docs', 'redesign'), { recursive: true })
    fs.writeFileSync(path.join(ROOT, 'docs', 'redesign', 'themes.json'), JSON.stringify(json, null, 1))
    fs.writeFileSync(path.join(ROOT, 'docs', 'redesign', 'theme-report.md'), report(out))
  }
  const css = emitCss(out.results), js = emitJs(out.results)
  const cssFile = path.join(ROOT, 'css', 'theme.css'), jsFile = path.join(ROOT, 'js', 'theme-data.js')
  if (process.argv.includes('--verify')) {   // npm run check: the shipped files must equal what the lab generates now
    const same = (f, v) => fs.existsSync(f) && fs.readFileSync(f, 'utf8') === v
    if (!same(cssFile, css) || !same(jsFile, js)) { console.log('theme lab: css/theme.css or js/theme-data.js is out of date: run node tools/redesign/theme-lab.js'); process.exit(1) }
  } else { fs.writeFileSync(cssFile, css); fs.writeFileSync(jsFile, js) }
  const fails = out.checks.filter(c => !c.pass)
  if (!quiet) for (const f of fails) console.log(`FAIL ${f.theme} ${f.mode}: ${f.name} = ${f.ratio} (needs ${f.max !== undefined ? '<= ' + f.max : '>= ' + f.min})`)
  console.log(`theme lab: ${out.checks.length} checks, ${fails.length} failing -> docs/redesign/themes.json, theme-report.md`)
  process.exit(fails.length ? 1 : 0)
}
if (require.main === module) main()
module.exports = { build, THEMES, ratio, hexToLch, lchToHex, mix }
