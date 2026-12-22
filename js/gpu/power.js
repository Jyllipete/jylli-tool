'use strict'
// GPU › Speed & power, the power limit: live draw against the limit and the slider (NVIDIA desktop only). The rules live in
// lib/gpu-power-limit.js and main.js (integer watts inside the driver's range, above-default needs a confirmation, read back after the write,
// thermal guard, restored on quit unless "keep"). This card only shows them and asks. Free users see the numbers; changing the limit is Premium.
;(function (root) {
  const api = { mount() { return null } }
  root.JylliGpuPower = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  if (typeof document === 'undefined') return

  const WHY = { laptop: 'plWhyLaptop', 'no-nvidia-gpu': 'plWhyNoNvidia', 'form-factor-unknown': 'plWhyForm', 'limits-unavailable': 'plWhyLimits', 'limits-inconsistent': 'plWhyLimits' }

  /** onState(limit info) is called after each read, so the power finder below can use the same answer. */
  function mount(card, ctx, onState) {
    const { T, esc, ui, S, root: R } = ctx
    let st = null, busy = false, msg = '', liveW = null, gone = false

    function paintLive() {
      const el = card.querySelector('[data-live]')
      if (!el || !st || !st.supported) return
      el.textContent = liveW == null ? '–' : Math.round(liveW) + ' W'
      const bar = card.querySelector('[data-pbar]')
      if (bar && liveW != null) bar.style.setProperty('--p', Math.max(0, Math.min(100, liveW / st.max * 100)))
    }
    function paint() {
      const head = `<div class="gp-sh"><h3 class="gp-h">${esc(ui('plTitle'))}</h3><span class="gp-muted">${esc(st && st.supported ? ui(st.current !== st.default ? 'plCustom' : 'plStock') : T('pwrSub'))}</span></div>`
      if (!st) { card.innerHTML = head + `<div class="gp-sk"></div>`; return }
      if (st.error) { card.innerHTML = head + `<p class="gp-muted">${esc(ui('plUnavailable'))}</p>`; return }
      if (!st.supported) { card.innerHTML = head + `<p class="gp-note">${JylliIcons.svg('circle-info')}${esc(ui(WHY[st.reason] || 'plUnsupported'))}</p>`; return }
      const cur = st.current
      const free = !S.premium
      card.innerHTML = head + `<p class="gp-muted">${esc(ui('plDesc'))}</p>
        <div class="gp-pwr"><div class="gp-pwr-now"><span>${esc(T('pwrNow'))}</span><b data-live>–</b></div><div class="gp-pwr-track" aria-hidden="true"><i data-pbar></i><u style="left:${Math.round((st.default - st.min) / (st.max - st.min) * 100)}%"></u></div></div>
        <div class="gp-pl-row"><input type="range" data-range min="${st.min}" max="${st.max}" step="1" value="${cur}" aria-label="${esc(ui('plTitle'))}"${free || busy ? ' disabled' : ''}><output data-out>${cur} W</output></div>
        <div class="gp-pl-scale"><span>${st.min} W</span><span>${esc(ui('plDefault'))}: ${st.default} W</span><span>${st.max} W</span></div>
        ${st.needsAdmin ? `<p class="gp-note" data-tone="warn">${JylliIcons.svg('triangle-exclamation')}${esc(ui('plNeedsAdmin'))} <button type="button" class="gp-sec sm" data-admin>${esc(ui('dashRelaunchAdmin'))}</button></p>` : ''}
        <div class="gp-actions">${free
    ? `<button type="button" class="gp-sec sm" data-p="premium">${JylliIcons.svg('crown')}${esc(T('unlock'))}</button>`
    : `<button type="button" class="gp-sec sm" data-p="apply"${busy ? ' disabled' : ''}>${esc(ui('plApply'))}</button><button type="button" class="gp-sec sm" data-p="reset"${busy || cur === st.default ? ' disabled' : ''}>${esc(ui('plReset'))}</button>`}</div>
        <div class="gp-pl-pol"><span>${esc(ui('plPolicy'))}</span><div class="gp-toggle" role="group" aria-label="${esc(ui('plPolicy'))}">${['session', 'persist'].map(v => `<button type="button" data-pol="${v}" aria-pressed="${(R.settings.gpuPowerLimitPolicy || 'session') === v}">${esc(ui('plPolicy_' + v))}</button>`).join('')}</div></div>
        <p class="gp-muted" data-msg role="status">${esc(msg)}</p>`
      const range = card.querySelector('[data-range]'), out = card.querySelector('[data-out]')
      if (range) range.oninput = () => { out.textContent = range.value + ' W' }
      paintLive()
    }
    async function refresh() {
      let r = null
      try { r = await R.api.gpuPowerLimitGet() } catch (e) { r = null }
      if (gone) return
      st = r || { error: true }
      paint()
      if (onState) onState(st)
    }
    async function apply() {
      const range = card.querySelector('[data-range]'); if (!st || !range) return
      const watts = Number(range.value)
      let above = false
      if (watts > st.default) {
        try { await R.showConfirm({ title: ui('plAboveTitle'), body: esc(ui('plAboveBody').replace('{w}', watts).replace('{d}', st.default)), okText: ui('plApply'), okStyle: 'warning' }); above = true } catch (e) { return }
      }
      busy = true; msg = ''; paint()
      const r = await R.api.gpuPowerLimitSet({ watts, confirmAboveDefault: above })
      busy = false
      if (r && r.ok) { try { R.JylliSound.play('apply') } catch (e) { /* no sound */ } ctx.toast(ui('plDone').replace('{w}', r.after), '', 'ok'); msg = ''; ctx.rescan() }
      else { try { R.JylliSound.play('warning') } catch (e) { /* no sound */ } msg = ui('plErr_' + ((r && r.reason) || 'write-failed')) || ui('plErr_write-failed'); if (r && r.reason === 'premium_required' && R.JylliPremium) R.JylliPremium.open() }
      await refresh()
    }
    async function reset() {
      busy = true; paint()
      const r = await R.api.gpuPowerLimitReset()
      busy = false
      if (r && r.ok) { ctx.toast(ui('plResetDone'), '', 'ok'); msg = ''; ctx.rescan() } else msg = ui('plErr_' + ((r && r.reason) || 'write-failed'))
      await refresh()
    }
    card.addEventListener('click', e => {
      const a = e.target.closest('[data-p],[data-pol],[data-admin]'); if (!a) return
      if (a.dataset.admin !== undefined) { R.api.relaunchAdmin(); return }
      if (a.dataset.pol) { R.settings.gpuPowerLimitPolicy = a.dataset.pol === 'persist' ? 'persist' : 'session'; R.api.saveSettings(R.settings); card.querySelectorAll('[data-pol]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.pol === R.settings.gpuPowerLimitPolicy))); return }
      if (a.dataset.p === 'apply') apply(); else if (a.dataset.p === 'reset') reset(); else if (a.dataset.p === 'premium' && R.JylliPremium) R.JylliPremium.open()
    })
    paint(); refresh()
    return { refresh, paint, state: () => (st && !st.error ? st : st ? { supported: false } : null), update(frame) { liveW = frame && frame.smi && frame.smi.power != null ? frame.smi.power : frame && frame.sensor && frame.sensor.power != null ? frame.sensor.power : null; paintLive() }, destroy() { gone = true; card.innerHTML = '' } }
  }

  api.mount = mount
})(typeof window !== 'undefined' ? window : globalThis)
