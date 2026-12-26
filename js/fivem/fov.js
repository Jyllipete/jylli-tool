'use strict'
// FiveM › FOV: our own sliders over the hidden engine (lib/fivem/fov). Setup downloads it once; it is on only while the player
// has switched it on. The ban warning is shown before anything is downloaded or started, and again for third person.
;(function (root) {
  if (typeof document === 'undefined') return
  const NS = root.JylliFivem
  const ERRORS = ['no-consent', 'files-changed', 'other-engine', 'start-failed', 'download-failed', 'bad-hash', 'runtime-unsigned', 'runtime-failed', 'blocked', 'locked', 'busy']
  const POLL_MS = 1500

  NS.views.fov = function (host, ctx) {
    const { T, esc, el, A, S, setHtml } = ctx
    const box = el('div', 'fv-fov')
    const head = el('section', 'fv-block'), body = el('section', 'fv-block'), third = el('section', 'fv-block'), foot = el('div', 'fv-fov-foot')
    box.append(head, body, third, foot)
    host.appendChild(box)
    const st = { data: null, busy: null, timer: null }
    const gone = () => S.disposed || host.hidden

    const num = v => (v > 0 ? '+' : '') + v
    const slider = (id, v, d, off) => `<div class="fv-fov-row"><label for="fv-fov-${id}">${esc(T('fov_' + id))}</label>${root.JylliControls.range({ id: 'fv-fov-' + id, label: T('fov_' + id), min: d.min, max: d.max, value: v, origin: 0, def: d.preset[id], signed: true, disabled: off, attrs: { 'data-act': 'slide', 'data-id': id } })}</div>`
    const check = (act, on, label) => `<label class="fv-fov-check">${root.JylliControls.sw({ as: 'input', on, attrs: { 'data-act': act } })}<span>${esc(label)}</span></label>`
    // Values go to the engine while the handle is still moving, so the game follows; one save at a time, newest wins.
    const draft = {}
    const keeper = root.JylliControls.saver({
      send: values => A().fivem2FovSet({ values }),
      ok: r => !!(r && r.values),
      done: r => { for (const k of Object.keys(draft)) delete draft[k]; if (!st.dragging) take(r) },
      fail: () => { for (const k of Object.keys(draft)) delete draft[k]; st.dragging = false; fail(); load() },
    })
    const btn = (cls, act, label, off) => `<button type="button" class="${cls}" data-act="${act}"${off || st.busy ? ' disabled' : ''}>${esc(label)}</button>`

    function paint() {
      const d = st.data
      if (st.dragging) return
      body.hidden = third.hidden = true
      if (S.report && !S.report.loc.installed) { setHtml(head, `<div class="fv-empty">${JylliIcons.svg('eye')}<h3>${esc(T('e_notInstalledT'))}</h3><p>${esc(T('e_notInstalledB'))}</p></div>`); setHtml(foot, ''); return }
      if (!d) { setHtml(head, `<p class="fv-muted" role="status">${esc(T('loading'))}</p>`); setHtml(foot, ''); return }
      if (!d.ok && !d.values) { setHtml(head, `<div class="fv-banner" data-tone="warn" role="alert"><span>${esc(T('fov_loadFail'))}</span>${btn('fv-sec', 'reload', T('retry'))}</div>`); setHtml(foot, ''); return }
      const warn = `<p class="fv-banner" data-tone="warn">${esc(T('fov_risk'))}</p>`
      if (d.files !== 'ok') {
        const mb = (d.bytes / 1e6).toLocaleString(root.settings && root.settings.language === 'fi' ? 'fi-FI' : 'en-US', { maximumFractionDigits: 1 })
        setHtml(head, `<h3 class="fv-h">${esc(T('fov_title'))}</h3><p>${esc(T('fov_intro'))}</p>${warn}` +
          (d.files === 'changed' ? `<p class="fv-banner" data-tone="warn" role="status">${esc(T('fov_changed'))}</p>` : '') +
          `<p class="fv-muted">${esc(T('fov_source', { mb }))}</p><div class="fv-line"><span class="fv-muted" role="status">${esc(st.busy === 'setup' ? T('fov_settingUp') : '')}</span>${btn('fv-cta', 'setup', st.busy === 'setup' ? T('working') : T('fov_setup'))}</div>`)
        setHtml(foot, '')
        return
      }
      const tone = d.state === 'working' ? 'ok' : d.state === 'waiting' ? 'warn' : d.state === 'off' ? 'idle' : 'danger'
      setHtml(head, `<div class="fv-line"><span><span class="fv-pill" data-tone="${tone}" role="status">${esc(T('fov_s_' + d.state))}</span></span>${btn(d.on ? 'fv-sec' : 'fv-cta', 'power', T(d.on ? 'turnOff' : 'turnOn'))}</div><p class="fv-muted">${esc(T('fov_sd_' + d.state))}</p><p class="fv-banner" data-tone="info">${esc(T('fov_closedFirst'))}</p>${warn}`)
      body.hidden = third.hidden = false
      const v = d.values
      setHtml(body, `<h3 class="fv-h">${esc(T('fov_views'))}</h3>${['fp', 'zoom', 'aim', 'veh'].map(id => slider(id, v[id], d)).join('')}` +
        check('bars', v.bars, T('fov_bars')) +
        `<div class="fv-btns">${btn('fv-sec', 'preset', T('fov_preset'))}${btn('fv-sec', 'zero', T('fov_zero'))}</div>`)
      setHtml(third, `<h3 class="fv-h">${esc(T('fov_tpT'))}</h3><p class="fv-muted">${esc(T('fov_tpB'))}</p>` +
        check('tpOn', v.tpOn, T('fov_tpOn')) + slider('tp', v.tp, d, !v.tpOn))
      setHtml(foot, `<p class="fv-muted">${esc(T('fov_credit'))}</p>${btn('fv-sec', 'remove', T('fov_remove'))}`)
    }

    function fail(r) { ctx.toast(T('fov_fail'), T('foverr_' + (ERRORS.includes(r && r.error) ? r.error : 'x')), 'err') }
    function take(r) {
      if (S.disposed || !r || r.reason === 'premium_required') return
      st.data = r.values ? r : { ...(st.data || {}), ...r }
      paint()
    }
    async function load() { take(await A().fivem2FovStatus().catch(() => ({ ok: false }))) }
    /** Only while the engine runs and the view is showing: that is the only time the state moves by itself. */
    function schedule() {
      clearTimeout(st.timer)
      st.timer = setTimeout(async () => {
        if (S.disposed) return
        if (!gone() && !st.busy && !st.dragging && !keeper.pending() && st.data && st.data.on) await load()
        schedule()
      }, POLL_MS)
    }
    async function confirm(key) {
      try { await ctx.confirm({ title: T('fov_cf_' + key + '_t'), body: T('fov_cf_' + key + '_b'), okText: T('fov_cf_' + key + '_ok'), okStyle: 'warning', icon: 'eye' }) } catch { return false }
      return true
    }
    async function agree() {
      if (st.data.consent) return true
      if (!(await confirm('base'))) return false
      take(await A().fivem2FovConsent({ kind: 'base' }).catch(() => null))
      return !!st.data.consent
    }
    async function run(key, call) {
      st.busy = key; paint()
      const r = await call().catch(() => ({ ok: false }))
      st.busy = null
      take(r && r.values ? r : st.data)
      if (!r || !r.ok) fail(r)
    }
    const set = async values => take(await A().fivem2FovSet({ values }).catch(() => null))
    function slide(s, now) {
      st.dragging = !now
      draft[s.dataset.id] = Number(s.value)
      st.data.values = { ...st.data.values, ...draft }
      keeper.push({ ...draft }, now)
    }

    box.addEventListener('input', e => {
      const s = e.target.closest('[data-act="slide"]')
      if (s) slide(s, false)
    })
    box.addEventListener('change', async e => {
      const s = e.target.closest('[data-act]'); if (!s) return
      if (s.dataset.act === 'slide') slide(s, true)
      else if (s.dataset.act === 'bars') await set({ bars: s.checked })
      else if (s.dataset.act === 'tpOn') {
        const on = s.checked
        if (on && !st.data.tpConsent) {
          if (!(await confirm('tp'))) { s.checked = false; return }
          take(await A().fivem2FovConsent({ kind: 'tp' }).catch(() => null))
        }
        await set({ tpOn: on })
      }
    })
    box.addEventListener('click', async e => {
      const b = e.target.closest('button[data-act]'); if (!b || b.disabled) return
      const act = b.dataset.act
      if (act === 'reload') load()
      else if (act === 'setup') { if (await agree()) await run('setup', () => A().fivem2FovSetup()) }
      else if (act === 'power') { const on = !st.data.on; if (!on || await agree()) await run('power', () => A().fivem2FovEnable({ on })) }
      else if (act === 'preset') await set(st.data.preset)
      else if (act === 'zero') await set({ fp: 0, zoom: 0, aim: 0, veh: 0, tp: 0, bars: false, tpOn: false })
      else if (act === 'remove') { if (await confirm('remove')) await run('remove', () => A().fivem2FovRemove()) }
    })

    paint(); load(); schedule()
    return { refresh() { paint(); load() }, destroy() { clearTimeout(st.timer) } }
  }
})(typeof window !== 'undefined' ? window : globalThis)
