'use strict'
// Home "Play": the installed games with what was recorded for each, and launch from here. Covers come from Steam's own cache on this PC
// (nothing is downloaded); other games get a generated card.
;(function (root) {
  if (typeof document === 'undefined') return
  const H = root.JylliHome = root.JylliHome || {}

  H.play = function (ctx) {
    const { q, S, T, A, V, set, agoText } = ctx
    const { esc } = V
    const covers = new Map()
    let data = null, failed = false, starting = null

    const hue = id => [...String(id)].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) % 360, 7)
    const words = g => ({
      ...g,
      hue: hue(g.id),
      when: g.last ? T('playLast', { ago: agoText(g.last) }) : T('playNever'),
      fps: g.avgFps ? (g.low1Fps ? T('playFps', { avg: g.avgFps, low: g.low1Fps }) : T('playFpsAvg', { avg: g.avgFps })) : T('playUnmeasured'),
    })

    function paintCovers() {
      for (const el of ctx.el.querySelectorAll('[data-cover]')) {
        const id = el.dataset.cover
        if (covers.has(id)) { const url = covers.get(id); if (url) { el.style.backgroundImage = `url("${url}")`; el.dataset.has = '1' } continue }
        covers.set(id, null)
        A().getGameCover(id).then(url => {
          if (!url || ctx.disposed()) return
          covers.set(id, url)
          const now = ctx.el.querySelector(`[data-cover="${CSS.escape(id)}"]`)
          if (now) { now.style.backgroundImage = `url("${url}")`; now.dataset.has = '1' }
        }).catch(() => {})
      }
    }

    function paint() {
      const host = q('#hm-play-b'), sec = q('#hm-play')
      if (!data && !failed) return
      sec.removeAttribute('aria-busy')
      q('#hm-play-more').hidden = !(data && data.more)
      if (data && data.more) q('#hm-play-more span').textContent = T('playMore', { n: data.more })
      if (failed) { set(host, V.empty('gamepad', T('playFailT'), T('playFailB'))); return }
      if (!data.games.length) { set(host, V.empty('gamepad', T('playNoneT'), T('playNoneB'))); return }
      set(host, `<ul class="hm-games">${data.games.map(g => V.gameCard(T, words(g), { premium: data.premium, starting })).join('')}</ul>`)
      paintCovers()
    }

    async function load() {
      try {
        const r = await A().home2Games()
        if (ctx.disposed()) return
        if (r && r.ok) { data = r; failed = false } else if (!data) failed = true
      } catch { if (!data) failed = true }
      paint()
    }

    async function launch(id) {
      if (starting) return
      starting = id; paint()
      let r = null
      try { r = await A().games2Launch({ gameId: id }) } catch { r = null }
      if (ctx.disposed()) return
      const g = data && data.games.find(x => x.id === id)
      if (!r || !r.ok) root.toast(esc(g ? g.name : ''), T('playLaunchFail'), 'err')
      // the game takes a while to appear: the button stays in "starting" so a second click cannot open it twice
      ctx.later(() => { starting = null; load() }, r && r.ok ? 8000 : 0)
    }

    const openGame = id => { showPage('game-opti'); try { JylliGamesPage.reveal(id) } catch {} }
    const acts = {
      launch: b => launch(b.dataset.game),
      game: b => openGame(b.dataset.game),
      compete: b => { showPage('game-opti'); try { JylliCompetePage.request(b.dataset.game) } catch {} },
      games: () => showPage('game-opti'),
    }
    return { paint, load, acts }
  }
})(typeof window !== 'undefined' ? window : globalThis)
