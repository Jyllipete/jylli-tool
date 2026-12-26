'use strict'
// Colour maths: contrast (WCAG), the palette taken from a wallpaper, and the worst-case readability of a see-through window.
// Pure; also loaded by the page (UMD).
;(function (root) {
  const HEX = /^#[0-9a-f]{6}$/i
  const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16))
  const hex = a => '#' + a.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')
  const lin = v => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4) }
  const lum = c => { const [r, g, b] = rgb(c).map(lin); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) }
  const mix = (a, b, t) => hex(rgb(a).map((v, i) => v + (rgb(b)[i] - v) * t))

  function hsl([r, g, b]) {
    r /= 255; g /= 255; b /= 255
    const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min
    if (!d) return [0, 0, l]
    const s = d / (1 - Math.abs(2 * l - 1))
    const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
    return [h * 60, Math.min(1, s), l]
  }
  function fromHsl(h, s, l) {
    const k = n => (n + h / 30) % 12, a = s * Math.min(l, 1 - l)
    return hex([0, 8, 4].map(n => 255 * (l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)))))
  }

  /** pixels: RGBA or BGRA bytes (bgra = true for Electron bitmaps). -> { accent, tintDark, tintLight, swatches[] } */
  function palette(pixels, bgra) {
    const bins = new Map()
    for (let i = 0; i + 3 < pixels.length; i += 4) {
      const c = bgra ? [pixels[i + 2], pixels[i + 1], pixels[i]] : [pixels[i], pixels[i + 1], pixels[i + 2]]
      const key = (c[0] >> 5) << 6 | (c[1] >> 5) << 3 | (c[2] >> 5)
      let b = bins.get(key)
      if (!b) bins.set(key, b = [0, 0, 0, 0])
      b[0] += c[0]; b[1] += c[1]; b[2] += c[2]; b[3]++
    }
    const all = [...bins.values()].map(b => { const c = [b[0] / b[3], b[1] / b[3], b[2] / b[3]]; const [h, s, l] = hsl(c); return { h, s, l, n: b[3] } })
    if (!all.length) return { accent: '#4c7ddb', tintDark: '#10131a', tintLight: '#eef1f6', swatches: [] }
    // Colourful beats merely common; near-black and near-white say nothing about the picture.
    const score = x => x.n * (0.05 + x.s * x.s) * (x.l > 0.12 && x.l < 0.88 ? 1 : 0.08)
    const ranked = all.slice().sort((a, b) => score(b) - score(a))
    const top = ranked[0]
    const grey = top.s < 0.12
    const accent = fromHsl(top.h, grey ? 0.08 : Math.max(0.42, Math.min(0.72, top.s)), grey ? 0.52 : Math.max(0.46, Math.min(0.58, top.l)))
    const swatches = []
    for (const x of ranked) {
      const c = fromHsl(x.h, x.s, x.l)
      if (swatches.every(s => Math.abs(rgb(s).reduce((t, v, i) => t + Math.abs(v - rgb(c)[i]), 0)) > 60)) swatches.push(c)
      if (swatches.length === 5) break
    }
    return { accent, tintDark: fromHsl(top.h, Math.min(0.3, top.s), 0.09), tintLight: fromHsl(top.h, Math.min(0.3, top.s), 0.93), swatches }
  }

  /**
   * Lowest text contrast a plain light or dark window can reach with these settings, over the worst background
   * (all black or all white behind the glass). Text fades with the window, so it is blended too.
   */
  function worstWindowContrast(windows, dark) {
    const bg = dark ? '#202020' : '#f3f3f3', fg = dark ? '#ffffff' : '#1a1a1a'
    const w = windows || {}
    const see = (w.material === 'clear' || w.material === 'glass') ? (w.opacity || 100) / 100 : 1
    const tint = HEX.test(w.tint || '') ? w.tint : bg
    const strength = see < 1 ? (w.tintStrength || 0) * 0.009 : 0
    let worst = Infinity
    for (const behind of ['#000000', '#ffffff']) {
      const glass = mix(behind, tint, strength)
      worst = Math.min(worst, ratio(mix(glass, fg, see), mix(glass, bg, see)))
    }
    return worst
  }

  /** Title bar text against the title bar colour, when both are set; otherwise null (Windows picks them). */
  function titleContrast(w) { return w && HEX.test(w.caption || '') && HEX.test(w.text || '') ? ratio(w.caption, w.text) : null }

  // What the desktop model and the pickers draw: Windows' own colours and the accents offered. Not app theme colours.
  const WIN = {
    accent: '#4c7ddb', body: { light: '#f3f3f3', dark: '#202020' }, bar: { light: '#f9f9f9', dark: '#1f1f1f' }, ink: { light: '#1a1a1a', dark: '#ffffff' },
    mica: { light: '#eceef4', dark: '#23232a' }, micaalt: { light: '#e2e5ee', dark: '#191920' }, taskbar: { light: '#eef0f5', dark: '#1b1b20' }, unset: '#808080',
  }
  const SWATCHES = ['#4c7ddb', '#2f9e8f', '#5a9e4b', '#c58b2f', '#c9645a', '#b25f9c', '#7d6fd1', '#6b7785']

  const api = { WIN, SWATCHES, HEX, rgb, hex, mix, lum, ratio, palette, worstWindowContrast, titleContrast }
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  else root.JylliLookColor = api
})(typeof window !== 'undefined' ? window : globalThis)
