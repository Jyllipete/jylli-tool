// What is behind the glass: one of three painted scenes, or the user's Windows wallpaper, blurred. Drawn once as a static
// layer (no live blur, nothing animates). Every colour stays inside the range js/glass/range.js measures contrast for
// (test/glass.test.js checks the scenes; the wallpaper is scaled into it here).
;(function (root) {
  // Each scene: base colour, then soft ellipses [colour, x%, y%, width%, height%]
  const SCENES = {
    grove: {
      dark: ['#2B2B2A', ['#5F7A4B', 3, 78, 55, 75], ['#898581', 100, 35, 50, 70], ['#65503E', 46, 104, 50, 45], ['#6C6A68', 52, -6, 75, 55], ['#252F21', 14, 30, 30, 40]],
      light: ['#D7D6D3', ['#BFD2B2', 3, 78, 55, 75], ['#FFFFFF', 100, 35, 50, 70], ['#D9C6B5', 46, 104, 50, 45], ['#F2F1EE', 52, -6, 75, 55], ['#C0CDB8', 14, 30, 30, 40]],
    },
    dawn: {
      dark: ['#222026', ['#6F4A60', 8, 88, 60, 70], ['#755F4B', 96, 92, 55, 60], ['#404363', 88, 0, 60, 60], ['#4C3850', 30, 8, 55, 55], ['#2A2330', 55, 55, 40, 40]],
      light: ['#E1DBE0', ['#DEC2CF', 8, 88, 60, 70], ['#EBD7C3', 96, 92, 55, 60], ['#C1C7DB', 88, 0, 60, 60], ['#D1C1D7', 30, 8, 55, 55], ['#F3EAE7', 55, 55, 40, 40]],
    },
    tide: {
      dark: ['#1B2226', ['#366165', 4, 90, 60, 65], ['#3D526A', 98, 18, 55, 75], ['#395C52', 72, 104, 55, 45], ['#414E61', 28, -4, 60, 50], ['#1D2F34', 52, 48, 45, 45]],
      light: ['#D6DDDF', ['#BCD8D6', 4, 90, 60, 65], ['#C0CBDC', 98, 18, 55, 75], ['#C4DCD0', 72, 104, 55, 45], ['#D9DFE9', 28, -4, 60, 50], ['#EDF2F1', 52, 48, 45, 45]],
    },
  }
  const IDS = ['grove', 'dawn', 'tide', 'wallpaper']

  function css(name, scheme) {
    const [base, ...blobs] = (SCENES[name] || SCENES.grove)[scheme === 'light' ? 'light' : 'dark']
    return blobs.map(([c, x, y, w, h]) => `radial-gradient(${w}% ${h}% at ${x}% ${y}%, ${c} 0%, ${c}B3 28%, ${c}00 72%)`).join(', ') + ', ' + base
  }

  /** One channel of a wallpaper pixel, squeezed into the measured range of the scheme. */
  function fit(v, scheme, range) {
    const R = range || root.JylliGlassRange.RANGE
    if (scheme === 'light') return Math.round(R.light.bound + v * (255 - R.light.bound) / 255)
    return Math.round(v * R.dark.bound / 255)
  }

  let cache = null   // { url (data URL from main), dark, light }
  function blurred(url, scheme) {
    return new Promise((resolve, reject) => {
      const img = new Image()
      img.onload = () => {
        const W = 480, H = Math.max(1, Math.round(W * img.height / img.width))
        const c = document.createElement('canvas'); c.width = W; c.height = H
        const g = c.getContext('2d', { willReadFrequently: true })
        g.filter = 'blur(14px) saturate(140%)'
        g.drawImage(img, -28, -28, W + 56, H + 56)   // past the edges, so the blur does not fade them
        const d = g.getImageData(0, 0, W, H)
        for (let i = 0; i < d.data.length; i += 4) {
          for (let k = 0; k < 3; k++) d.data[i + k] = fit(d.data[i + k], scheme)
          d.data[i + 3] = 255
        }
        g.putImageData(d, 0, 0)
        resolve(c.toDataURL('image/jpeg', 0.92))
      }
      img.onerror = () => reject(new Error('wallpaper unreadable'))
      img.src = url
    })
  }

  let turn = 0
  /** Paint `el`. Falls back to Grove whenever the wallpaper cannot be read. */
  async function paint(el, name, scheme) {
    const mine = ++turn
    if (name !== 'wallpaper') { el.style.background = css(name, scheme); el.dataset.scene = SCENES[name] ? name : 'grove'; return el.dataset.scene }
    try {
      if (!cache) {
        const r = await root.api.glassWallpaper()
        if (!r || !r.ok || !r.url) throw new Error('no wallpaper')
        cache = { url: r.url }
      }
      cache[scheme] = cache[scheme] || await blurred(cache.url, scheme)
      if (mine !== turn) return el.dataset.scene
      el.style.background = `url("${cache[scheme]}") center / cover no-repeat`
      el.dataset.scene = 'wallpaper'
    } catch {
      if (mine !== turn) return el.dataset.scene
      el.style.background = css('grove', scheme); el.dataset.scene = 'grove'
    }
    return el.dataset.scene
  }
  const forget = () => { cache = null; turn++ }

  const api = { SCENES, IDS, css, fit, paint, forget }
  root.JylliBackdrop = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof window !== 'undefined' ? window : globalThis)
