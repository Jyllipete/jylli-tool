// Settings tab: formatting and small decisions with no DOM and no IPC (tested in test/settings-ui.test.js).
;(function (root) {
  'use strict'

  /** 0 -> "0 KB", 1536 -> "2 KB", 1.2e6 -> "1.1 MB" */
  function bytes(n) {
    const v = Math.max(0, Number(n) || 0)
    if (v < 1024) return v ? '1 KB' : '0 KB'
    const units = ['KB', 'MB', 'GB']
    let x = v / 1024, i = 0
    while (x >= 1024 && i < units.length - 1) { x /= 1024; i++ }
    return (i === 0 || x >= 100 ? Math.round(x) : x.toFixed(1)) + ' ' + units[i]
  }

  /** "#rrggbb" or "rgb(r, g, b)" -> [r,g,b], else null */
  function parseColor(s) {
    const t = String(s || '').trim()
    let m = /^#([0-9a-f]{6})$/i.exec(t)
    if (m) return [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16))
    m = /^#([0-9a-f]{3})$/i.exec(t)
    if (m) return Array.from(m[1], c => parseInt(c + c, 16))
    m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(t)
    return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null
  }
  const lum = ([r, g, b]) => { const f = c => { const x = c / 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4) }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
  /** WCAG contrast ratio, or null when either colour cannot be read. */
  function contrast(a, b) {
    const x = parseColor(a), y = parseColor(b)
    if (!x || !y) return null
    const l1 = lum(x), l2 = lum(y)
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
  }

  /** { key, n } for the age_* strings, or null when never. */
  function age(ts, now) {
    if (!ts) return null
    const s = Math.max(0, Math.floor((now - ts) / 1000))
    if (s < 60) return { key: 'age_now', n: 0 }
    if (s < 3600) return { key: 'age_min', n: Math.floor(s / 60) }
    if (s < 86400) return { key: 'age_h', n: Math.floor(s / 3600) }
    return { key: 'age_d', n: Math.floor(s / 86400) }
  }

  const SENSOR_GROUPS = [
    ['cpu', ['cpu.load', 'cpu.temp.package', 'cpu.power']],
    ['gpu', ['gpu0.load', 'gpu0.temp.core', 'gpu0.temp.hotspot', 'gpu0.power', 'gpu0.clock.core', 'gpu0.vram.used', 'gpu0.fan.rpm', 'gpu0.fan.pct']],
    ['ram', ['ram.used']],
    ['disk', ['disk0.temp']],
    ['net', ['net.rx', 'net.tx']],
  ]
  /** capabilities map -> grouped rows and how many of them are readable. */
  function sensors(caps) {
    const c = caps || {}
    let ok = 0, total = 0
    const groups = SENSOR_GROUPS.map(([id, keys]) => ({ id, rows: keys.map(key => {
      const cap = c[key] || { available: false, reason: 'no-sensor' }
      total++; if (cap.available) ok++
      return { key, available: !!cap.available, reason: cap.reason || null, source: [cap.source, cap.detail].filter(Boolean).join(' · '), rateHz: cap.rateHz || null }
    }) }))
    return { groups, ok, total }
  }

  /** What "Start with Windows" really is: on | off | broken (switched on, no task) | dev (this build cannot create one). */
  function startupState(setting, info) {
    if (info && info.packaged === false) return 'dev'
    if (setting && info && info.startupTask === false) return 'broken'
    return setting ? 'on' : 'off'
  }

  /** The text copied for support: facts only, nothing that identifies the person (paths under the user folder are shortened). */
  function buildDetails(info) {
    const i = info || {}
    const short = p => String(p || '?').replace(/([\\/]Users[\\/])[^\\/]+/i, '$1<user>')
    return [
      'Jylli Tool ' + (i.appVersion || '?') + (i.packaged === false ? ' (development build)' : ''),
      'Electron ' + (i.electron || '?') + ' · Chromium ' + (i.chrome || '?') + ' · Node ' + (i.node || '?'),
      'OS ' + (i.os || '?') + ' ' + (i.arch || ''),
      'Administrator: ' + (i.admin === true ? 'yes' : i.admin === false ? 'no' : 'unknown'),
      'Installed in: ' + short(i.installPath),
      'App data: ' + short(i.dataPath),
    ].join('\n')
  }

  const api = { bytes, parseColor, contrast, age, sensors, startupState, buildDetails, SENSOR_GROUPS }
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  else root.JylliSettingsPure = api
})(typeof window !== 'undefined' ? window : globalThis)
