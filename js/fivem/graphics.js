'use strict'
// FiveM › Graphics: the gta5_settings.xml editor (display, textures, lighting, world, effects, anti-aliasing) with a before → after
// list and presets that only lower, plus the texture memory settings in fivem.cfg.
;(function (root) {
  if (typeof document === 'undefined') return
  const NS = root.JylliFivem

  NS.views.graphics = function (host, ctx) {
    const { T, esc, el, A, S } = ctx
    const { merged, undoErrorKey } = NS.pure
    const Gfx = root.JylliFivemGraphics
    const st = { pending: {}, cfg: {} }
    const box = el('div', 'fv-gfx')
    const cfgBox = el('section', 'fv-block')
    host.append(box, cfgBox)
    const optLabel = l => (/^[a-z]/i.test(l) ? T('o_' + l) : l)
    const gfx = () => S.report && S.report.gfx
    const running = () => !!(S.report && S.report.running)
    /** FiveM rewrites its files on exit, so edits wait; "Check again" refreshes the state once it is closed. */
    const runningBanner = () => `<div class="fv-banner" data-tone="warn" role="status"><span>${esc(T('gameRunningW'))}</span><button type="button" class="fv-sec" data-act="rescan">${esc(T('recheck'))}</button></div>`

    function paint() {
      const r = S.report
      if (!r) { box.innerHTML = ctx.noReport(); return }
      if (!r.loc.installed) { box.innerHTML = empty('notInstalled'); return }
      const g = gfx()
      if (!g) { box.innerHTML = empty('noGfx'); return }
      if (!g.structure) { box.innerHTML = empty('corruptGfx'); return }
      const vals = merged(g.values, st.pending)
      const load = Gfx.load(vals)
      const groups = Gfx.GROUPS.map(gr => {
        const rows = Gfx.DEFS.filter(d => d.group === gr && g.values[d.key] != null).map(d => {
          const cur = vals[d.key], changed = Object.prototype.hasOwnProperty.call(st.pending, d.key)
          const opts = d.opts.map(o => `<option value="${esc(o[0])}"${Gfx.canonValue(d.key, cur) === o[0] ? ' selected' : ''}>${esc(optLabel(o[1]))}</option>`).join('')
          const unknown = Gfx.canonValue(d.key, cur) == null ? `<option value="" selected>${esc(T('customValue', { v: cur }))}</option>` : ''
          return `<div class="fv-grow" data-changed="${changed}"><label for="fv-g-${esc(d.key)}"><span class="fv-gl">${esc(T('g_' + d.key))}</span>${d.impact ? `<span class="fv-imp" role="img" aria-label="${esc(T('impact', { n: d.impact }))}">${'<i></i>'.repeat(d.impact)}</span>` : ''}</label><select id="fv-g-${esc(d.key)}" class="fv-in" data-key="${esc(d.key)}">${unknown}${opts}</select></div>`
        }).join('')
        return rows ? `<section class="fv-gg"><h3 class="fv-h">${esc(T('gg_' + gr))}</h3>${rows}</section>` : ''
      }).join('')
      const n = Object.keys(st.pending).length
      const tex = vals.TextureQuality != null && g.textureLimit != null && Number(vals.TextureQuality) > g.textureLimit
      box.innerHTML = `<div class="fv-gtop"><div class="fv-meter" data-tone="${load == null ? 'idle' : load < 30 ? 'ok' : load < 60 ? 'warn' : 'danger'}"><div class="fv-meter-h"><span>${esc(T('loadT'))}</span><strong>${load == null ? '–' : esc(load) + '%'}</strong></div><progress class="fv-meter-bar" max="100" value="${load == null ? 0 : load}" aria-label="${esc(T('loadT'))}"></progress><p class="fv-muted">${esc(T('loadNote'))}</p></div>` +
        `<div class="fv-presets" role="group" aria-label="${esc(T('presets'))}">${['cpu', 'gpu', 'balanced', 'quality'].map(p => `<button type="button" class="${p === suggested() ? 'fv-cta' : 'fv-sec'}" data-preset="${p}">${esc(T('pre_' + p))}</button>`).join('')}</div></div>` +
        (suggested() ? `<p class="fv-muted">${esc(T('preSuggest_' + suggested()))}</p>` : '') +
        (g.screen && g.screen.width ? `<p class="fv-muted">${esc(T('screenNote', { w: g.screen.width, h: g.screen.height, hz: g.screen.hz || '–' }))}</p>` : '') +
        (running() ? runningBanner() : '') +
        (g.vramMB ? `<p class="fv-muted">${esc(T('vramNote', { gb: Math.round(g.vramMB / 102.4) / 10 }))}</p>` : `<p class="fv-muted">${esc(T('vramUnknown'))}</p>`) +
        (tex ? `<p class="fv-banner" data-tone="warn" role="status">${esc(T('t_texture-vram', { q: vals.TextureQuality, limit: g.textureLimit, vram: Math.round(g.vramMB / 102.4) / 10 }))}</p>` : '') +
        `<div class="fv-ggrid">${groups}</div>` +
        diff(g) +
        `<div class="fv-bar2"><span class="fv-muted">${esc(n ? T('pending', { n }) : T('noPending'))}</span><span class="fv-bar2-b"><button type="button" class="fv-sec" data-act="undo"${(r.undoable || {}).gfx && !running() ? '' : ' disabled'}>${esc(T('undoGfx'))}</button><button type="button" class="fv-sec" data-act="discard"${n ? '' : ' disabled'}>${esc(T('discard'))}</button><button type="button" class="fv-cta" data-act="apply"${n && !running() ? '' : ' disabled'}>${esc(n ? T('applyN', { n }) : T('apply'))}</button></span></div>`
    }
    const suggested = () => { const id = S.overview && S.overview.limit && S.overview.limit.id; return id === 'cpu' || id === 'gpu' ? id : null }
    /** Every waiting change as before → after, so nothing is written unseen. */
    function diff(g) {
      const name = (key, v) => { const o = Gfx.BY_KEY[key].opts.find(x => x[0] === Gfx.canonValue(key, v)); return o ? optLabel(o[1]) : v }
      const rows = Object.keys(st.pending).map(k => `<li><span>${esc(T('g_' + k))}</span><span class="fv-mono">${esc(name(k, g.values[k]))} → <strong>${esc(name(k, st.pending[k]))}</strong></span></li>`).join('')
      return rows ? `<section class="fv-block"><h3 class="fv-h">${esc(T('diffT'))}</h3><ul class="fv-diff">${rows}</ul></section>` : ''
    }
    /** fivem.cfg: the two vehicle texture limits and the extended texture budget. Absent means FiveM's default. */
    function paintCfg() {
      const r = S.report, Cfg = root.JylliFivemCfg
      if (!r || !r.loc.installed) { cfgBox.innerHTML = ''; return }
      if (!r.cfg) { cfgBox.innerHTML = `<h3 class="fv-h">${esc(T('texT'))}</h3><p class="fv-muted">${esc(T('texNone'))}</p>`; return }
      const rows = Cfg.KEYS.map(key => {
        const d = Cfg.BY_KEY[key], cur = r.cfg[key] == null ? d.def : r.cfg[key]
        const val = st.cfg[key] != null ? Number(st.cfg[key]) : cur
        const opts = [...new Set([...d.opts, val])].sort((a, b) => a - b).map(o => `<option value="${o}"${o === val ? ' selected' : ''}>${o}${o === d.def ? ' · ' + esc(T('isDefault')) : ''}</option>`).join('')
        return `<div class="fv-grow" data-changed="${st.cfg[key] != null}"><label class="fv-ik" for="fv-c-${key}"><span class="fv-gl">${esc(T('c_' + key))}</span><span class="fv-muted">${esc(T('cd_' + key))}</span></label><select id="fv-c-${key}" class="fv-in" data-cfg="${key}"${running() ? ' disabled' : ''}>${opts}</select></div>`
      }).join('')
      const n = Object.keys(st.cfg).length
      cfgBox.innerHTML = `<h3 class="fv-h">${esc(T('texT'))}</h3><p class="fv-muted">${esc(T('texB'))}</p>${rows}<div class="fv-line"><span class="fv-muted">${esc(n ? T('pending', { n }) : T('noPending'))}</span><span class="fv-btns"><button type="button" class="fv-sec" data-act="cfg-undo"${(r.undoable || {}).cfg && !running() ? '' : ' disabled'}>${esc(T('undo'))}</button><button type="button" class="fv-cta" data-act="cfg-apply"${n && !running() ? '' : ' disabled'}>${esc(n ? T('applyN', { n }) : T('apply'))}</button></span></div>`
    }
    cfgBox.addEventListener('change', e => {
      const s = e.target.closest('[data-cfg]'); if (!s) return
      const key = s.dataset.cfg, d = root.JylliFivemCfg.BY_KEY[key], cur = S.report.cfg[key] == null ? d.def : S.report.cfg[key]
      if (Number(s.value) === cur) delete st.cfg[key]; else st.cfg[key] = s.value
      paintCfg()
    })
    cfgBox.addEventListener('click', async e => {
      const b = e.target.closest('[data-act]'); if (!b || b.disabled) return
      if (b.dataset.act === 'cfg-apply') {
        const r = await A().fivem2CfgWrite({ changes: st.cfg }).catch(() => null)
        if (r && r.ok) { st.cfg = {}; ctx.toast(T('cfgSaved', { n: r.changed.length }), T('gfxSavedB'), 'ok'); ctx.rescan() }
        else ctx.toast(T('cfgFail'), T('werr_' + ((r && r.error) || 'x')), 'err')
      } else {
        const r = await A().fivem2Undo({ id: 'cfg' }).catch(() => null)
        st.cfg = {}; ctx.toast(r && r.ok ? T('undoDone') : T('undoFail'), r && r.ok ? '' : T(undoErrorKey(r && r.error)), r && r.ok ? 'ok' : 'err'); ctx.rescan()
      }
    })
    const empty = k => `<div class="fv-empty">${JylliIcons.svg('sliders')}<h3>${esc(T('e_' + k + 'T'))}</h3><p>${esc(T('e_' + k + 'B'))}</p></div>`

    box.addEventListener('change', e => {
      const s = e.target.closest('select[data-key]'); if (!s || !s.value) return
      const g = gfx(), key = s.dataset.key
      if (Gfx.canonValue(key, g.values[key]) === s.value) delete st.pending[key]; else st.pending[key] = s.value
      paint()
    })
    box.addEventListener('click', async e => {
      const p = e.target.closest('[data-preset]')
      if (p) {
        const r = await A().fivem2GfxPreset({ name: p.dataset.preset }).catch(() => null)
        if (r && r.ok) { st.pending = r.changes; paint(); if (!Object.keys(r.changes).length) ctx.toast(T('presetSame'), '', 'ok') } else ctx.toast(T('presetFail'), '', 'err')
        return
      }
      const b = e.target.closest('[data-act]'); if (!b) return
      if (b.dataset.act === 'rescan') ctx.rescan()
      else if (b.dataset.act === 'discard') { st.pending = {}; paint() }
      else if (b.dataset.act === 'apply') {
        const changes = st.pending, n = Object.keys(changes).length
        try { await ctx.confirm({ title: T('cf_gfx_t'), body: T('cf_gfx_b', { n }), okText: T('cf_gfx_ok'), okStyle: 'warning', icon: 'sliders' }) } catch { return }
        const r = await A().fivem2GfxWrite({ changes }).catch(() => null)
        if (r && r.ok) { st.pending = {}; ctx.toast(T('gfxSaved', { n: r.changed.length }), T('gfxSavedB'), 'ok'); ctx.rescan() }
        else ctx.toast(T('gfxFail'), T('werr_' + ((r && r.error) || 'x')), 'err')
      } else if (b.dataset.act === 'undo') {
        const r = await A().fivem2Undo({ id: 'gfx' }).catch(() => null)
        ctx.toast(r && r.ok ? T('undoDone') : T('undoFail'), r && r.ok ? '' : T(undoErrorKey(r && r.error)), r && r.ok ? 'ok' : 'err'); st.pending = {}; ctx.rescan()
      }
    })
    paint(); paintCfg()
    return { refresh() { paint(); paintCfg() } }
  }
})(typeof window !== 'undefined' ? window : globalThis)
