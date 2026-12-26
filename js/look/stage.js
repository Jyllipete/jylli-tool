'use strict'
// Personalize: the desktop model. Draws the user's monitors and wallpaper with sample windows styled by a theme document,
// so a preset can be judged before anything in Windows changes. It only shows what this PC can do (status.caps).
;(function (root) {
  const C = () => root.JylliLookColor
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

  /** What the sample windows should look like for this theme on this PC. */
  function look(doc, status, active) {
    const caps = status.caps || {}, cur = status.current || {}, sys = (doc && doc.system) || {}
    let w = (doc && doc.windows) || {}
    if (!active && w.inactive) w = { ...w, ...w.inactive }
    const on = !!w.enabled
    const appsLight = typeof sys.appsLight === 'boolean' ? sys.appsLight : cur.appsLight !== false
    const systemLight = typeof sys.systemLight === 'boolean' ? sys.systemLight : cur.systemLight !== false
    const accent = sys.accent || cur.accent || C().WIN.accent
    let material = on ? (w.material || 'none') : 'none'
    if ((material === 'glass' || material === 'acrylic') && caps.glass === false) material = 'clear'
    if ((material === 'mica' || material === 'micaalt') && caps.material === false) material = 'none'
    const see = material === 'clear' || material === 'glass'
    const dark = on && typeof w.darkTitle === 'boolean' ? w.darkTitle : !appsLight
    const WIN = C().WIN, mode = l => (l ? 'light' : 'dark')
    const body = WIN.body[mode(appsLight)]
    const tint = w.tint || body
    const opacity = see ? (w.opacity || 100) / 100 : 1
    const strength = see ? (w.tintStrength || 0) / 100 : 0
    const rgb = h => C().rgb(h).join(',')
    const corners = on && caps.corners !== false ? (w.corners || 'round') : 'round'
    return {
      material, appsLight, systemLight, accent,
      body: `rgba(${rgb(strength ? C().mix(body, tint, strength * 0.55) : body)},${see ? Math.max(0.35, opacity - 0.22) : 1})`,
      blur: material === 'glass' || material === 'acrylic' ? '18px' : '0px',
      title: on && w.caption ? w.caption : material === 'mica' || material === 'micaalt' ? WIN[material][mode(!dark)] : sys.accentOnTitles ? accent : WIN.bar[mode(!dark)],
      titleText: on && w.text ? w.text : sys.accentOnTitles && !(on && w.caption) ? WIN.ink.dark : WIN.ink[mode(!dark)],
      ink: WIN.ink[mode(appsLight)],
      border: on && w.border === 'none' ? 'transparent' : on && w.border ? w.border : sys.accentOnTitles ? accent : appsLight ? 'rgba(0,0,0,.16)' : 'rgba(255,255,255,.14)',
      radius: corners === 'square' ? '0px' : corners === 'small' ? '4px' : '9px',
      taskbar: sys.accentOnTaskbar && !systemLight ? accent : WIN.taskbar[mode(systemLight)],
      taskbarAlpha: doc && doc.taskbar ? doc.taskbar.seethrough / 100 : 1,
      set: { ...cur.settings, ...sys.settings },
    }
  }

  const monitorsOf = status => {
    const list = ((status.current && status.current.monitors) || []).filter(m => m && m.w > 0 && m.h > 0)
    return list.length ? list : [{ id: '*', x: 0, y: 0, w: 1920, h: 1080 }]
  }

  function sample(kind, T) {
    const lines = '<i class="lk-l"></i><i class="lk-l"></i><i class="lk-l"></i>'
    return `<div class="lk-win lk-win-${kind}" data-win="${kind}"><div class="lk-tb"><span>${esc(T(kind === 'a' ? 'sampleFront' : 'sampleBack'))}</span><b></b><b></b><b></b></div><div class="lk-body">${lines}<span class="lk-pill"></span></div></div>`
  }

  const hot = area => `data-act="area" data-v="${area}"`
  const taskbar = main => `<div class="lk-bar" ${hot('taskbar')}><span class="lk-apps"><b class="lk-startb" ${hot('start')}></b><em class="lk-search-m"></em><b class="lk-taskview"></b><b></b><b></b><b></b></span>${main ? '<span class="lk-clock">20:45<i>:07</i></span>' : ''}</div>`
  const desktop = () => `<div class="lk-icons" ${hot('desktop')}><b data-icon="iconThisPc"></b><b data-icon="iconRecycleBin"></b><b data-icon="iconUserFolder"></b><b data-icon="iconNetwork"></b></div><div class="lk-startm" ${hot('start')}><em></em><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div><div class="lk-pointer" ${hot('pointer')}></div>`

  /** Builds the model into `host` once per monitor layout; update() restyles it. */
  function mount(host, T) {
    let sig = ''
    function build(status, thumbs) {
      const mons = monitorsOf(status)
      const x0 = Math.min(...mons.map(m => m.x)), y0 = Math.min(...mons.map(m => m.y))
      const x1 = Math.max(...mons.map(m => m.x + m.w)), y1 = Math.max(...mons.map(m => m.y + m.h))
      const W = x1 - x0, H = y1 - y0
      const main = mons.reduce((a, m) => (m.x === 0 && m.y === 0 ? m : a), mons[0])
      host.innerHTML = `<div class="lk-desk" style="aspect-ratio:${W}/${H};max-width:calc(280px*${(W / H).toFixed(4)})">${mons.map(m => `<div class="lk-mon" data-mon="${esc(m.id)}" style="left:${(m.x - x0) / W * 100}%;top:${(m.y - y0) / H * 100}%;width:${m.w / W * 100}%;height:${m.h / H * 100}%"><div class="lk-paper" ${hot('colours')}></div>${m === main ? desktop() + sample('b', T) + sample('a', T) : ''}${taskbar(m === main)}</div>`).join('')}</div>`
      host.querySelectorAll('.lk-mon').forEach((el, i) => { const t = thumbs[mons[i].id] || mons[i].thumb; if (t) el.querySelector('.lk-paper').style.backgroundImage = `url("${t}")` })
    }
    return {
      update(doc, status, area) {
        const thumbs = {}
        for (const i of (doc && doc.system && doc.system.wallpaper && doc.system.wallpaper.items) || []) if (i.thumb) thumbs[i.monitor] = i.thumb
        const mons = monitorsOf(status)
        if (thumbs['*']) for (const m of mons) thumbs[m.id] = thumbs['*']
        const next = JSON.stringify(mons.map(m => [m.x, m.y, m.w, m.h, (thumbs[m.id] || m.thumb || '').length]))
        if (next !== sig) { sig = next; build(status, thumbs) }
        for (const el of host.querySelectorAll('[data-win]')) {
          const l = look(doc, status, el.dataset.win === 'a')
          el.dataset.material = l.material
          el.dataset.act = 'area'; el.dataset.v = 'windows'
          el.style.setProperty('--lk-body', l.body)
          el.style.setProperty('--lk-blur', l.blur)
          el.style.setProperty('--lk-title', l.title)
          el.style.setProperty('--lk-title-ink', l.titleText)
          el.style.setProperty('--lk-ink', l.ink)
          el.style.setProperty('--lk-border', l.border)
          el.style.setProperty('--lk-radius', l.radius)
          el.style.setProperty('--lk-accent', l.accent)
        }
        const l = look(doc, status, true)
        for (const el of host.querySelectorAll('.lk-bar')) { el.style.setProperty('--lk-taskbar', l.taskbar); el.style.setProperty('--lk-taskbar-alpha', String(l.taskbarAlpha)); el.style.setProperty('--lk-accent', l.accent); el.dataset.light = l.systemLight ? '1' : '0' }
        const s = l.set, desk = host.querySelector('.lk-desk')
        desk.dataset.area = area || ''
        desk.dataset.align = s.taskbarAlign || 'center'
        desk.dataset.autohide = s.taskbarAutoHide ? '1' : '0'
        desk.dataset.search = s.searchStyle || 'box'
        desk.dataset.taskview = s.taskView === false ? '0' : '1'
        desk.dataset.seconds = s.clockSeconds ? '1' : '0'
        desk.dataset.screens = s.allScreens === false ? 'main' : 'all'
        for (const i of host.querySelectorAll('[data-icon]')) i.hidden = s.desktopIcons === false || !(s[i.dataset.icon] === undefined ? i.dataset.icon === 'iconRecycleBin' : s[i.dataset.icon])
      },
    }
  }

  const api = { mount, look }
  root.JylliLookStage = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof window !== 'undefined' ? window : globalThis)
