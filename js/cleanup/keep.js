'use strict'
// Cleanup, the Keep clean view (Premium): the rule, what it may take, when it waits, what grew, and the folders never to be touched.
// The choices and the facts come from main (lib/cleanup/keep.js decides); this file only shows them.
;(function (root) {
  const G = 1073741824
  const CATS = [['caches', 'broom'], ['installers', 'download'], ['temp', 'folder'], ['versions', 'clock-rotate-left'], ['leftovers', 'ghost'], ['drivers', 'microchip']]
  const LIMITS = { threshold: ['thresholdBytes', [1, 2, 5, 10, 20]], free: ['freeBytes', [10, 20, 50, 100, 200]] }
  if (typeof document === 'undefined') return

  root.JylliCleanupExtras.keep = function (host, ctx) {
    const { T, esc, fmt } = ctx
    const ico = n => root.JylliIcons.svg(n)
    const call = async (name, ...a) => { try { return await root.api[name](...a) } catch (e) { return null } }
    const toast = (text, tone) => { try { root.toast('', text, tone || 'ok', 3000) } catch (e) { /* toast not ready */ } }
    const loc = () => (root.settings && root.settings.language === 'fi' ? 'fi-FI' : 'en-GB')
    const day = ts => new Date(ts).toLocaleDateString(loc(), { day: 'numeric', month: 'short' })
    if (!(root.settings && root.settings.isPremium)) {
      host.innerHTML = `<section class="cu-lock" data-sg-home><div class="cu-lock-ico">${root.JylliSign.mark('autopilot', 'j-ic')}</div>
        <h3>${root.JylliSign.tag('autopilot', { press: true })} ${esc(T('keepLockTitle'))}</h3><p>${esc(T('keepLockSub'))}</p>
        <button type="button" class="cu-cta" data-sg-open="autopilot">${ico('unlock')}<span>${esc(T('unlock'))}</span></button><small>${esc(T('freeStays'))}</small></section>`
      return
    }
    host.innerHTML = '<div class="cu-skel"><i></i><i></i></div>'
    let D = null

    function paint() {
      const r = D.rule, on = r.mode !== 'off'
      const state = !on ? T('keepOffSub') : D.waiting && D.waiting !== 'premium' ? T('wait_' + D.waiting) : T('keepReady')
      const last = D.last ? T('keepLast', { date: day(D.last.ts), size: fmt(D.last.freedBytes + D.last.heldBytes) }) : T('keepNever')
      const limit = LIMITS[r.mode]
      host.innerHTML = `<div class="cu-keep">
        <section class="cu-panel cu-keep-top" data-sg-home data-on="${on}"><header><h3>${root.JylliSign.tag('autopilot', { word: false, press: true })} ${esc(T(on ? 'keepOn' : 'keepOff'))}</h3><p>${esc(state)}</p><p>${esc(last)}</p></header>
          <div class="cu-keep-rule" ${root.JylliSign.attrs('autopilot')}>
            <div class="j-seg tk-seg jk" role="tablist" aria-label="${esc(T('keepWhen'))}">${['off', 'weekly', 'threshold', 'free'].map(m => `<button type="button" class="j-seg-item${r.mode === m ? ' j-seg-active' : ''}" role="tab" aria-selected="${r.mode === m}" data-mode="${m}"><span>${esc(T('rule_' + m))}</span></button>`).join('')}</div>
            ${limit ? `<div class="cu-keep-limit" role="group" aria-label="${esc(T('rule_' + r.mode))}">${limit[1].map(n => `<button type="button" class="cu-mini-b" aria-pressed="${Math.round(r[limit[0]] / G) === n}" data-limit="${n}">${n} GB</button>`).join('')}</div>` : ''}
          </div></section>
        <section class="cu-panel" data-sg-home><header><h3>${esc(T('keepTake'))}</h3><p>${esc(T('keepTakeSub'))}</p></header>
          <ul class="cu-flist cu-cats">${CATS.map(([id, icon]) => {
            const needAdmin = id === 'drivers' && !D.admin
            const size = D.amounts ? D.amounts[id] || 0 : null
            return `<li><input type="checkbox" class="jy-check" data-cat="${id}"${r.take.includes(id) ? ' checked' : ''} aria-label="${esc(T('cat_' + id))}"><span class="cu-fn"><b>${ico(icon)} ${esc(T('cat_' + id))}</b><em>${esc(T('catd_' + id))}</em>${needAdmin ? `<em class="warn">${esc(T('keepAdmin'))}</em>` : ''}</span><span class="cu-fsize">${size == null ? '' : esc(fmt(size))}</span></li>`
          }).join('')}</ul>${D.scannedTs ? `<p class="cu-r-note">${esc(T('keepSizes', { date: day(D.scannedTs) }))}</p>` : ''}</section>
        <div class="cu-keep-side">
          <section class="cu-panel"><header><h3>${esc(T('growTitle'))}</h3><p>${esc(T('growSub'))}</p></header>
            ${D.growth.length ? `<ul class="cu-flist">${D.growth.map(x => `<li><span class="cu-fico">${ico('folder')}</span><span class="cu-fn" title="${esc(x.path)}"><b>${esc(x.path.slice(x.path.lastIndexOf(String.fromCharCode(92)) + 1))}</b><em>${esc(x.path)}</em></span><span class="cu-fsize">+${esc(fmt(x.grew))}</span><em class="cu-fsize">${esc(T('growDays', { d: x.days }))}</em></li>`).join('')}</ul>` : `<p class="cu-empty sm">${esc(T('growNone'))}</p>`}</section>
          <section class="cu-panel"><header><h3>${esc(T('keepWaitTitle'))}</h3></header>
            <ul class="cu-waits">${[['game', 'gamepad'], ['battery', 'battery-half'], ['active', 'computer-mouse']].map(([k, icon]) => `<li class="${D.waiting === k ? 'now' : ''}">${ico(icon)}<span>${esc(T('wait_' + k + '_s'))}</span></li>`).join('')}</ul></section>
          <section class="cu-panel"><header><h3>${esc(T('neverTitle'))}</h3><p>${esc(T('neverSub'))}</p></header>
            ${D.never.length ? `<ul class="cu-flist">${D.never.map((p, i) => `<li><span class="cu-fico">${ico('shield-halved')}</span><span class="cu-fn"><em>${esc(p)}</em></span><span></span><button type="button" class="cu-mini-b" data-allow="${i}">${esc(T('neverRemove'))}</button></li>`).join('')}</ul>` : `<p class="cu-empty sm">${esc(T('neverNone'))}</p>`}</section>
        </div></div>`
    }
    async function load() {
      const [g, n] = await Promise.all([call('cleanup2AutopilotGet'), call('cleanup2NeverList')])
      if (!host.isConnected) return
      if (!g || !g.ok) { host.innerHTML = `<p class="cu-empty">${esc(T('histFail'))}</p>`; return }
      D = { ...g, growth: g.growth || [], never: (n && n.paths) || [] }
      paint()
    }
    async function save(change) {
      const r = await call('cleanup2AutopilotSet', change)
      if (!r || !r.ok) { toast(T('runFailed'), 'warn'); return load() }
      D.rule = r.rule
      paint()
      toast(T('autoSaved'))
    }
    host.addEventListener('click', async e => {
      const b = e.target.closest('button'); if (!b || !D) return
      const d = b.dataset
      if (d.mode) save({ mode: d.mode })
      else if (d.limit) save({ [LIMITS[D.rule.mode][0]]: Number(d.limit) * G })
      else if (d.allow) { await call('cleanup2NeverRemove', D.never[Number(d.allow)]); load() }
    })
    host.addEventListener('change', e => {
      if (!e.target.matches('[data-cat]') || !D) return
      const take = [...host.querySelectorAll('[data-cat]:checked')].map(x => x.dataset.cat)
      save({ take })
    })
    host.addEventListener('cu:shown', load)
    load()
  }
})(typeof window !== 'undefined' ? window : globalThis)
