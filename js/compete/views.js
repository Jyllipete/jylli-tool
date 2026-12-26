'use strict'
// Competitive Mode: the markup. Every function takes the page's state and returns HTML; the page (js/compete/page.js) wires it.
// Four faces of one stage: ready (pick a game, see exactly what will change), arming (each change read back), live, and result.
;(function (root) {
  const U = root.JylliCompetePure
  const T = (k, v) => tG('compete', k, v)
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
  const ic = (n, o) => root.JylliIcons.svg(n, o)
  const has = v => typeof v === 'number' && Number.isFinite(v)
  const fps = v => (has(v) && v > 0 ? String(Math.round(v)) : '–')
  const ms = v => (has(v) && v > 0 ? v.toFixed(1) : '–')
  const busy = st => st.session.state !== 'idle'

  const gameById = (st, id) => st.games.find(g => g.id === id) || null
  const stepsOf = st => (busy(st) ? st.session.steps : st.preview && st.preview.id === st.selected ? st.preview.steps : null) || []

  // ── the stage: which game, and the one button ──────────────────────────────
  function picker(st) {
    const sel = gameById(st, st.selected)
    const shown = busy(st) ? st.session.name || '' : sel ? sel.name : ''
    return `<div class="cp-combo">
      <input class="cp-input" id="cp-input" type="text" role="combobox" aria-expanded="${st.open}" aria-controls="cp-list" aria-autocomplete="list" autocomplete="off" spellcheck="false" ${busy(st) ? 'disabled' : ''}
        placeholder="${esc(T('pick'))}" value="${esc(st.open ? st.query : shown)}" aria-label="${esc(T('search'))}">
      <button type="button" class="cp-caret" id="cp-caret" tabindex="-1" aria-hidden="true" ${busy(st) ? 'disabled' : ''}>${ic('chevron-down')}</button>
      <div class="cp-list" id="cp-list" role="listbox" aria-label="${esc(T('search'))}" ${st.open ? '' : 'hidden'}>${st.open ? list(st) : ''}</div>
    </div>`
  }

  function list(st) {
    const found = U.filterGames(st.games, st.query)
    if (!found.length) return `<div class="cp-empty">${esc(T('none'))}</div>`
    return found.map((g, i) => `<div class="cp-opt${i === st.hi ? ' cp-hi' : ''}" role="option" data-id="${esc(g.id)}" aria-selected="${g.id === st.selected}">${root.JylliArt.mini({ id: g.id, name: g.name })}<span class="cp-opt-name">${esc(g.name)}</span><span class="cp-badge">${esc(U.STORES[g.source] || g.source)}</span></div>`).join('')
  }

  function goButton(st) {
    if (busy(st)) return `<button type="button" class="cp-go cp-go-stop" id="cp-go" ${st.session.state === 'ending' ? 'disabled' : ''}>${ic('stop')}<span>${esc(T(st.session.state === 'ending' ? 'ending' : 'stop'))}</span></button>`
    const sel = gameById(st, st.selected)
    const running = st.preview && st.preview.id === st.selected && st.preview.running
    return `<button type="button" class="cp-go" id="cp-go" data-tour="compete-go" ${!sel ? 'disabled' : ''}>${ic('bolt')}<span>${esc(T(running ? 'join' : 'start'))}</span></button>`
  }

  /** What holds this game back, from its own recordings. Says nothing it did not record. */
  function limits(st) {
    const p = st.preview
    if (busy(st) || !p || p.id !== st.selected) return ''
    const h = p.history
    if (!h || !h.sessions) return `<p class="cp-limit cp-muted">${ic('circle-info')}<span>${esc(T('noHistory'))}</span></p>`
    const chip = (k, v, u) => `<div class="cp-stat"><span class="cp-stat-k">${esc(T(k))}</span><span class="cp-stat-v">${v}<small>${u}</small></span></div>`
    return `<div class="cp-recent">
      <div class="cp-stats">${chip('avg', fps(h.avg), ' FPS')}${chip('low1', fps(h.low1), ' FPS')}${has(h.display) ? chip('delay', ms(h.display), ' ms') : ''}</div>
      <p class="cp-limit"><span class="cp-dot" data-tone="${h.side ? 'warn' : 'ok'}"></span><span>${esc(T('side_' + (h.side || 'none')))} <span class="cp-muted">${esc(T('fromN', { n: h.sessions }))}</span></span></p>
    </div>`
  }

  function stage(st) {
    const sel = gameById(st, st.selected)
    const status = U.statusFor(st.session, st.games.length, st.ended)
    const art = sel || (busy(st) ? { id: st.session.gameId, name: st.session.name } : null)
    const phase = busy(st) ? (st.session.state === 'running' && st.session.armed !== false ? 'live' : 'arming') : 'ready'
    return `<div class="cp-stage" data-phase="${phase}" data-tour="compete-stage">
      <div class="cp-art">${art ? root.JylliArt.cover({ id: art.id, name: art.name }, { wide: true, cls: 'cp-cover' }) : `<span class="cp-art-empty">${ic('trophy')}</span>`}</div>
      <div class="cp-head">
        <p class="cp-kicker"><span class="cp-pulse" data-phase="${phase}"></span>${esc(T('kicker_' + phase))}</p>
        ${picker(st)}
        <p class="cp-status${st.error ? ' cp-err' : ''}" role="status">${st.error ? esc(T(st.error)) : (!busy(st) && !st.ended && !st.games.length && !st.loaded ? esc(T('loading')) : esc(T(status.key, status.vars)))}</p>
        ${limits(st)}
      </div>
      <div class="cp-act">${goButton(st)}<p class="cp-act-sub">${esc(T(busy(st) ? 'actStop' : 'actStart'))}</p></div>
    </div>`
  }

  // ── live ───────────────────────────────────────────────────────────────────
  function liveBody(st) {
    return `<div class="cp-live" id="cp-live">
      <div class="cp-meters">
        ${['fps', 'low1', 'delay'].map(k => `<div class="cp-meter" data-m="${k}"><span class="cp-meter-k">${esc(T(k === 'fps' ? 'now' : k))}</span><span class="cp-meter-v" id="cp-m-${k}">–</span><span class="cp-meter-u">${k === 'delay' ? 'ms' : 'FPS'}</span></div>`).join('')}
      </div>
      <p class="cp-limiter" id="cp-limiter">${esc(T(st.session.recording === false ? 'noFrames' : 'waitFrames'))}</p>
      <div class="cp-river pu-river pu-river-s" id="cp-river" data-hint="${esc(T(st.session.recording === false ? 'noFrames' : 'waitFrames'))}" role="img" aria-label="${esc(T('riverLabel'))}"></div>
      <div class="cp-cols">
        <section class="cp-box"><h4>${ic('shield-halved')}${esc(T('o_guard'))}</h4><div id="cp-guard">${guardBody(st)}</div></section>
        <section class="cp-box"><h4>${ic('chart-line')}${esc(T('o_proof'))}</h4><div id="cp-proof">${proofBody(st)}</div></section>
      </div>
    </div>`
  }

  function guardBody(st) {
    const step = (st.session.steps || []).find(s => s.id === 'guard')
    if (!st.premium) return `<p class="cp-muted">${esc(T('guardLocked'))}</p>${root.JylliSign.tag('compete', { word: true, press: true })}`
    if (!step || step.state !== 'apply') return `<p class="cp-muted">${esc(T(step && step.reason ? 'r_' + step.reason : 'guardOff'))}</p>`
    const acts = (st.live && st.live.acts) || []
    const held = (st.live && st.live.guard && st.live.guard.held) || 0
    const head = `<p class="cp-big-line"><span class="cp-dot" data-tone="${held ? 'warn' : 'ok'}"></span>${esc(T(held ? 'guardHolding' : 'guardCalm'))}</p>`
    return head + (acts.length ? `<ul class="cp-acts">${acts.map(a => `<li><b>${esc(a.n)}</b><span>${esc(a.why === 'disk' ? T('whyDisk', { n: Math.round(a.io) }) : T('whyCpu', { n: Math.round(a.cpu) }))}</span></li>`).join('')}</ul>` : `<p class="cp-muted">${esc(T('guardNone'))}</p>`)
  }

  function proofBody(st) {
    if (!st.premium) return `<p class="cp-muted">${esc(T('proofLocked'))}</p>`
    const p = (st.live && st.live.proof) || st.session.proof
    const names = list => list.map(id => T('o_' + id)).join(', ')
    if (!p) {
      const kept = (st.session.steps || []).filter(s => s.measured).map(s => s.id)
      return `<p class="cp-muted">${esc(kept.length ? T('proofKnown', { list: names(kept) }) : T('proofNothing'))}</p>`
    }
    if (p.phase === 'done') return `<p class="cp-big-line"><span class="cp-dot" data-tone="${p.verdict === 'keep' ? 'ok' : 'idle'}"></span>${esc(T('v_' + p.verdict))}</p>${p.verdict === 'keep' ? `<p class="cp-muted">${esc(T('gain', { avg: signed(p.avgPct), low: signed(p.lowPct) }))}</p>` : ''}`
    if (p.phase === 'settle') return `<p class="cp-muted">${esc(T('proofSettle'))}</p>`
    const at = Math.min(p.pairs + 1, p.of)
    return `<p class="cp-big-line"><span class="cp-dot" data-tone="${p.on ? 'ok' : 'idle'}"></span>${esc(T(p.on ? 'proofOn' : 'proofOff'))}</p>
      <div class="cp-progress" role="progressbar" aria-valuemin="0" aria-valuemax="${p.of}" aria-valuenow="${p.pairs}"><i style="--p:${Math.round(p.pairs / p.of * 100)}%"></i></div>
      <p class="cp-muted">${esc(T('proofPair', { n: at, of: p.of, list: names(p.levers) }))}</p>`
  }
  const signed = v => (has(v) ? (v > 0 ? '+' : '') + v : '–')

  // ── result ─────────────────────────────────────────────────────────────────
  function result(st) {
    const r = st.ended || (!busy(st) && st.results[st.selected]) || null
    if (busy(st) || !r || r.why === 'no-game-found') return ''
    const rows = U.resultRows(r.summary)
    const metric = m => {
      const unit = m.key === 'display' ? 'ms' : 'FPS'
      const tone = m.usual == null ? 'idle' : (m.better === 'up' ? m.now > m.usual : m.now < m.usual) ? 'ok' : 'warn'
      return `<div class="cp-res" data-tone="${tone}"><span class="cp-meter-k">${esc(T(m.key === 'display' ? 'delay' : m.key))}</span>
        <span class="cp-res-v">${m.now}<small> ${unit}</small></span>
        <span class="cp-res-c">${m.usual == null ? esc(T('noUsual')) : esc(T('usual', { v: m.usual, unit }))}</span>
        ${m.of ? `<span class="cp-res-c">${esc(T(m.better === 'up' ? 'beatsUp' : 'beatsDown', { n: m.beats, of: m.of }))}</span>` : ''}</div>`
    }
    const back = (r.steps || []).filter(s => s.ok && s.id !== 'guard' && s.id !== 'tray')
    const guard = r.guard && r.guard.acts && r.guard.acts.length ? `<section class="cp-box"><h4>${ic('shield-halved')}${esc(T('guardDid'))}</h4><ul class="cp-acts">${r.guard.acts.map(a => `<li><b>${esc(a.n)}</b><span>${esc(T('heldFor', { n: a.seconds }))}</span></li>`).join('')}</ul></section>` : ''
    const pr = r.proof && r.proof.phase === 'done' ? `<section class="cp-box"><h4>${ic('chart-line')}${esc(T('o_proof'))}</h4><p class="cp-big-line"><span class="cp-dot" data-tone="${r.proof.verdict === 'keep' ? 'ok' : 'idle'}"></span>${esc(T('v_' + r.proof.verdict))}</p>${r.proof.verdict === 'keep' ? `<p class="cp-muted">${esc(T('gain', { avg: signed(r.proof.avgPct), low: signed(r.proof.lowPct) }))}</p>` : ''}</section>` : ''
    const pending = r.graphics && r.graphics.state === 'pending', failed = r.graphics && r.graphics.state === 'failed'
    const putBack = back.length ? `<section class="cp-box"><h4>${ic('rotate-left')}${esc(T(pending || failed ? 'backPartly' : 'backAll'))}</h4>
      <ul class="cp-acts">${back.map(s => {
        const gfx = s.id === 'graphics'
        const note = gfx && pending ? T('backWhenClosed') : gfx && failed ? T('backFailed') : gfx && r.graphics && r.graphics.kept && r.graphics.kept.length ? T('backKept', { n: r.graphics.kept.length }) : T('backDone')
        return `<li><b>${esc(T('o_' + s.id))}${gfx && s.level ? ': ' + esc(T('l_' + s.level)) : ''}</b><span data-tone="${gfx && (pending || failed) ? 'warn' : 'ok'}">${gfx && (pending || failed) ? ic('clock') : ic('check')} ${esc(note)}</span></li>`
      }).join('')}</ul>
      <a href="#" class="cp-link" id="cp-hist">${esc(T('history'))}</a></section>` : ''
    if (!rows.length && !guard && !pr && !putBack) return ''
    return `<div class="cp-result">
      <h3>${esc(T(st.ended ? 'resultT' : 'lastT'))}</h3>
      ${rows.length ? `<div class="cp-ress">${rows.map(metric).join('')}</div><p class="cp-muted cp-fine">${esc(T('compareNote'))}</p>` : `<p class="cp-muted">${esc(T('noNumbers'))}</p>`}
      <div class="cp-cols">${pr}${guard}${putBack}</div>
    </div>`
  }

  // ── the plan: every change, what it does, how sure we are, and its switch ──
  function control(st, row, locked) {
    const o = st.opts, dis = busy(st) || locked, id = 'cp-o-' + row.id
    if (row.kind === 'check') return root.JylliControls.sw({ as: 'input', id, on: !!o[row.id], disabled: !!dis, label: T('o_' + row.id), attrs: { 'data-opt': row.id } })
    if (row.kind === 'level') return `<div class="cp-seg" role="radiogroup" aria-label="${esc(T('o_graphics'))}">${U.LEVELS.map(v => `<button type="button" role="radio" data-level="${v}" aria-checked="${o.graphics === v}" tabindex="${o.graphics === v ? 0 : -1}" ${dis ? 'disabled' : ''}>${esc(T('l_' + v))}</button>`).join('')}</div>`
    const values = row.id === 'priority' ? ['normal', 'above', 'high'] : U.coreChoices(st.cores, o.cores)
    const prefix = row.id === 'priority' ? 'p_' : 'c_'
    return `<select class="cp-sel" id="${id}" data-opt="${row.id}" ${dis ? 'disabled' : ''} aria-label="${esc(T('o_' + row.id))}">${values.map(v => `<option value="${v}" ${o[row.id] === v ? 'selected' : ''}>${esc(T(prefix + v))}</option>`).join('')}</select>`
  }

  function state(st, row, step) {
    const b = U.badgeFor(row.id, step ? [step] : [])
    if (!b || b.kind === 'lock') return ''
    if (b.kind === 'ok') return `<span class="cp-state" data-tone="ok">${ic('check')}${esc(T('s_ok'))}</span>`
    if (b.kind === 'skip') return `<span class="cp-state" data-tone="${b.reason === 'no-gain' || /^gfx-already|^already/.test(b.reason) ? 'idle' : 'warn'}">${esc(T('r_' + b.reason))}</span>`
    if (b.kind === 'testing') return `<span class="cp-state" data-tone="accent">${esc(T('s_testing'))}</span>`
    if (busy(st)) return `<span class="cp-state" data-tone="idle"><span class="cp-spin"></span>${esc(T('s_arming'))}</span>`
    return `<span class="cp-state" data-tone="idle">${esc(T('s_will'))}</span>`
  }

  /** The exact values the graphics level writes, old -> new. */
  function changes(step) {
    if (!step || !step.changes || !step.changes.length) return ''
    const short = k => k.replace(/^.*\|/, '').replace(/^setting\.(videocfg_)?/, '')
    return `<details class="cp-changes"><summary>${esc(T('nSettings', { n: step.changes.length }))}</summary><ul>${step.changes.map(c => `<li><span>${esc(short(c.key))}</span><code>${esc(c.from)}</code>${ic('arrow-right')}<code>${esc(c.to)}</code></li>`).join('')}</ul></details>`
  }

  function rowHtml(st, row) {
    const locked = row.premium && !st.premium
    const step = stepsOf(st).find(s => s.id === row.id) || null
    const tag = U.tagFor(row.id, step)
    const grid = row.id === 'cores' && st.opts.cores === 'custom' && !locked ? customGrid(st) : ''
    const off = !locked && !busy(st) && (row.kind === 'check' ? !st.opts[row.id] : row.id === 'graphics' ? st.opts.graphics === 'off' : row.id === 'priority' ? st.opts.priority === 'normal' : st.opts.cores === 'all')
    return `<div class="cp-row${locked ? ' cp-locked' : ''}${off ? ' cp-off' : ''}" data-row="${row.id}"${locked ? ` title="${esc(T('locked'))}" tabindex="0" role="button" data-sg-open="compete"` : ''}>
      <div class="cp-lab">
        <span class="cp-name"><label for="cp-o-${row.id}">${esc(T('o_' + row.id))}</label>${row.premium ? root.JylliSign.tag('compete', { word: locked }) : ''}${tag ? `<span class="cp-tag" data-tag="${tag}" title="${esc(T('tagh_' + tag))}">${esc(T('tag_' + tag))}</span>` : ''}</span>
        <span class="cp-help">${esc(T('h_' + row.id))}</span>
        ${row.id === 'graphics' && !locked ? changes(step) : ''}
      </div>
      <div class="cp-ctl"${row.premium && !locked ? ' ' + root.JylliSign.attrs('compete') : ''}>${control(st, row, locked)}${locked ? '' : state(st, row, step)}</div>
      ${grid}</div>`
  }

  function customGrid(st) {
    const dis = busy(st), sel = new Set(st.opts.customCpus)
    const btn = k => `<button type="button" class="cp-mini" data-preset="${k}" ${dis ? 'disabled' : ''}>${esc(T('cu_' + k))}</button>`
    const cells = st.cores.cpus.map(c => `<label class="cp-cell"><input type="checkbox" class="jy-check" data-cpu="${c.n}" ${sel.has(c.n) ? 'checked' : ''} ${dis ? 'disabled' : ''}> ${esc(T('cu_cpu', { n: c.n }))}${c.smt ? ` <span class="cp-t" title="${esc(T('cu_thread'))}">(T)</span>` : ''}</label>`).join('')
    return `<div class="cp-grid"><div class="cp-presets">${['all', 'none', 'smtOn', 'smtOff'].map(btn).join('')}</div><div class="cp-cells">${cells}</div>${sel.size < 4 ? `<p class="cp-hint">${esc(T('cu_hint'))}</p>` : ''}</div>`
  }

  function plan(st) {
    const sel = gameById(st, st.selected)
    return `<div class="cp-plan" data-tour="compete-plan">
      <div class="cp-plan-head">
        <div><h3>${esc(T('planT'))}</h3><p class="cp-muted">${esc(T('note'))}</p></div>
        <div class="cp-tools">
          ${U.isPick(st.opts) || busy(st) ? '' : `<button type="button" class="cp-ghost cp-pick" id="cp-reset">${ic('wand-magic-sparkles')}${esc(T('usePick'))}</button>`}
          <button type="button" class="cp-ghost" id="cp-shortcut" ${!sel || busy(st) ? 'disabled' : ''} ${!st.premium ? `title="${esc(T('locked'))}" data-sg-open="compete"` : root.JylliSign.attrs('compete')}>${ic('up-right-from-square')}${esc(T('shortcut'))}${root.JylliSign.tag('compete', { word: !st.premium })}</button>
          <button type="button" class="cp-ghost" id="cp-browse" ${busy(st) ? 'disabled' : ''}>${ic('folder-open')}${esc(T('browse'))}</button>
          <button type="button" class="cp-ghost" id="cp-rescan" ${busy(st) ? 'disabled' : ''}>${ic('rotate')}${esc(T('rescan'))}</button>
        </div>
      </div>
      <div class="cp-groups">${U.GROUPS.map(g => `<section class="cp-group" data-group="${g.id}"><h4>${ic(g.icon)}${esc(T('g_' + g.id))}</h4>${g.rows.map(r => rowHtml(st, r)).join('')}</section>`).join('')}</div>
      <p class="cp-muted cp-fine">${esc(T('leftOut'))}</p>
    </div>`
  }

  root.JylliCompeteViews = { stage, liveBody, guardBody, proofBody, result, plan, list, stepsOf }
})(typeof window !== 'undefined' ? window : globalThis)
