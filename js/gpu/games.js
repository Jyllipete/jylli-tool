'use strict'
// GPU › Per game: which graphics card each game is set to use (Windows) and its own NVIDIA driver settings (Premium). Every value shown was read from
// Windows or the driver; every change is read back before it counts (lib/gpu/games.js). The game list and each game's program come from Jylli's Games.
;(function (root) {
  const api = { mount() { return null } }
  root.JylliGpuPerGame = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  if (typeof document === 'undefined') return

  const CARDS = ['default', 'high', 'low']

  api.mount = function (slot, ctx) {
    const { T, Tn, esc, S, P } = ctx
    slot.innerHTML = `<section class="gp-head" data-tone="idle"><h2 class="gp-title">${esc(T('gmTitle'))}</h2><p class="gp-lead">${esc(T('gmLead'))}</p><p class="gp-muted" data-note></p></section><section class="gp-block" data-list></section>`
    const note = slot.querySelector('[data-note]'), box = slot.querySelector('[data-list]')

    const insight = g => {
      const hit = (S.played || []).find(p => p.id === g.id || String(p.name).toLowerCase() === g.name.toLowerCase())
      return hit && hit.verdict !== 'unknown' ? `<span class="gp-tag" data-v="${hit.verdict}">${esc(T('play_' + hit.verdict))}</span>` : ''
    }
    const option = (value, cur, label) => `<option value="${value}"${String(value) === String(cur) ? ' selected' : ''}>${esc(label)}</option>`
    const label = (key, v) => (typeof v === 'number' ? T('ch_frameCap_n', { n: v }) : v === 'other' ? T('ch_custom') : v == null ? T('drvUnread') : T('ch_' + key + '_' + v))

    function setting(g, key, hz) {
      const cur = g.driver[key]
      if (!S.premium) return `<div class="gp-field"><span>${esc(T('set_' + key))}</span><b>${esc(label(key, cur))}</b></div>`
      const choices = key === 'frameCap' ? P.capChoices(hz, typeof cur === 'number' ? cur : null) : P.CHOICES[key]
      const custom = cur === 'other' || cur == null ? `<option value="" selected disabled>${esc(label(key, cur))}</option>` : ''
      return `<label class="gp-field"><span>${esc(T('set_' + key))}</span><select data-scope="${esc(g.id)}" data-set="${key}"${S.writing || cur == null ? ' disabled' : ''}>${custom}${choices.map(c => option(c, cur, label(key, c))).join('')}</select></label>`
    }

    function gameHtml(g, hz, several) {
      const nv = S.facts && S.facts.gpu && S.facts.gpu.vendor === 'nvidia'
      const exe = g.exe ? g.exe.split('\\').pop() : ''
      let body = ''
      if (!g.exe) body = `<p class="gp-muted">${esc(T('gmNoExe'))}</p>`
      else {
        const card = several ? (g.card === null ? `<div class="gp-field"><span>${esc(T('gmCard'))}</span><b>${esc(T('drvUnread'))}</b></div>`
          : `<label class="gp-field"><span>${esc(T('gmCard'))}</span><select data-card="${esc(g.id)}"${S.writing ? ' disabled' : ''}>${g.card === 'other' ? `<option value="" selected disabled>${esc(T('ch_custom'))}</option>` : ''}${CARDS.map(c => option(c, g.card, T('card_' + c))).join('')}</select></label>`) : ''
        const drv = !nv ? '' : g.driver ? P.GAME_SETTINGS.map(k => setting(g, k, hz)).join('') : `<p class="gp-muted">${esc(T('drvFail'))}</p>`
        body = card || drv ? `<div class="gp-fields">${card}${drv}</div>` : ''
      }
      return `<li class="gp-game"><div class="gp-game-h"><span class="gp-game-n"><b>${JylliArt.mini({ id: g.id, name: g.name, exe: g.exe })}${esc(g.name)}</b><span>${esc(exe)}</span></span>${g.running ? `<span class="gp-tag rec">${esc(T('gmRunning'))}</span>` : ''}${insight(g)}</div>${body}${/^fivem\b/.test(g.id) ? `<p class="gp-muted">${esc(T('gmFivem'))}</p>` : ''}</li>`
    }

    function paint() {
      const g = S.games, f = S.facts
      const several = !!(f && f.gpus > 1)
      const nv = !!(f && f.gpu && f.gpu.vendor === 'nvidia')
      note.textContent = [f && f.gpus === 1 ? T('gmOneCard') : '', f && f.gpu && !nv ? T('drvOther') : ''].filter(Boolean).join(' ')
      let html
      if (!g) html = S.gamesError ? `<div class="gp-empty"><b>${esc(T('gmFailT'))}</b><span>${esc(T('gmFailS'))}</span><button type="button" class="gp-sec sm" data-act="reload">${esc(T('retry'))}</button></div>` : root.JylliTab.skeleton('rows', 3)
      else if (!g.games.length) html = `<div class="gp-empty">${JylliIcons.svg('gamepad')}<b>${esc(T('gmNoneT'))}</b><span>${esc(T('gmNoneS'))}</span><button type="button" class="gp-sec sm" data-act="library">${esc(T('gmOpenGames'))}</button></div>`
      else {
        const hz = Math.max(0, ...P.displayRows((f && f.displays) || []).map(d => d.best))      // the monitor's best rate, not the one it runs now
        const locked = nv && !S.premium ? `<div class="gp-line"><span class="gp-line-t"><b>${esc(T('gmLockedT'))}</b><span>${esc(T('gmLockedS'))}</span></span><button type="button" class="gp-sec sm" data-act="premium">${JylliIcons.svg('crown')}${esc(T('unlock'))}</button></div>` : ''
        html = `<div class="gp-sh"><h3 class="gp-h">${esc(Tn('gmCount', g.games.length))}</h3><button type="button" class="gp-sec sm" data-act="reload"${S.gamesLoading ? ' disabled' : ''}>${JylliIcons.svg('arrows-rotate')}${esc(T('rescan'))}</button></div>${locked}<ul class="gp-games">${g.games.map(x => gameHtml(x, hz, several)).join('')}</ul>`
      }
      if (box.__html !== html) {
        const a = document.activeElement
        const key = a && box.contains(a) ? (a.dataset.card ? `[data-card="${CSS.escape(a.dataset.card)}"]` : a.dataset.set ? `[data-scope="${CSS.escape(a.dataset.scope)}"][data-set="${a.dataset.set}"]` : null) : null
        box.__html = html; box.innerHTML = html
        if (key) { const n = box.querySelector(key); if (n) n.focus({ preventScroll: true }) }
      }
    }

    slot.addEventListener('change', e => {
      const t = e.target
      if (!t.value) return
      if (t.dataset.card) { box.__html = null; ctx.setCard(t.dataset.card, t.value) }
      else if (t.dataset.set) { box.__html = null; ctx.setDriver(t.dataset.scope, t.dataset.set, /^\d+$/.test(t.value) ? Number(t.value) : t.value) }
    })
    slot.addEventListener('click', e => {
      const b = e.target.closest('[data-act]'); if (!b) return
      if (b.dataset.act === 'reload') ctx.loadGames(true)
      else if (b.dataset.act === 'premium') { if (root.JylliPremium) root.JylliPremium.open() }
      else if (b.dataset.act === 'library' && root.showPage) root.showPage('game-opti')
    })

    return { paint, load() { if (!S.games) ctx.loadGames(); paint() }, destroy() {} }
  }
})(typeof window !== 'undefined' ? window : globalThis)
