'use strict'
// Settings > Privacy > Support bundle: the preview sheet. It shows exactly what lib/support/bundle.js wrote, then saves it or sends it into the
// user's own Discord ticket. The page holds no bundle logic: main builds, redacts and sends (`support2-*`).
;(function (root) {
  const api = { open() {}, resultKey: r => (r && r.ok ? 'sent' : 'r_' + (REASONS.includes(r && r.reason) ? r.reason : 'failed')) }
  const REASONS = ['no_ticket', 'not_signed_in', 'rate_limited', 'offline', 'too_large', 'banned', 'busy', 'failed']
  api.REASONS = REASONS
  root.JylliSupportSheet = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  if (typeof document === 'undefined') return

  const INVITE = 'https://discord.gg/jylligraffat'
  const T = (k, v) => root.tG('support2', k, v)

  /** ctx: { el, esc, T } of the page (for the shared sheet); b: the answer of support2-build. */
  api.open = function open(ctx, b) {
    const Sheet = root.JylliNetworkViews, esc = ctx.esc
    const kb = n => Math.max(1, Math.round(n / 1024))
    const parts = b.sections.filter(s => s.id !== 'header').map(s => `<li><span>${esc(T('sec_' + s.id))}</span><b>${esc(T('size', { n: kb(s.bytes) }))}</b></li>`).join('')
    const { wrap } = Sheet.openSheet(ctx, `<header class="nt-sheet-h"><h3>${esc(T('sheetT'))}</h3><p>${esc(T('sheetS'))}</p></header>
      <div class="sb-body">
        <ul class="sb-parts" aria-label="${esc(T('included'))}">${parts}</ul>
        <p class="sb-note"><b>${esc(T('out'))}</b> ${esc(T('outS'))} ${esc(T('outCaveat'))}${b.trimmed ? ' ' + esc(T('trimmed')) : ''}</p>
        <pre class="sb-pre" tabindex="0" role="region" aria-label="${esc(T('previewL'))}"></pre>
        <p class="sb-note">${esc(T(b.signedIn ? 'sendNote' : 'signIn'))}</p>
        <div class="sb-result" role="status" aria-live="polite"></div>
      </div>
      <footer class="nt-sheet-f"><button type="button" class="nt-sec" data-close>${esc(T('close'))}</button>
        <button type="button" class="nt-sec" data-sb="save"><i class="fa fa-file-arrow-down" aria-hidden="true"></i><span>${esc(T('save'))}</span></button>
        <button type="button" class="nt-cta" data-sb="send"${b.signedIn ? '' : ' disabled'}><i class="fa fa-paper-plane" aria-hidden="true"></i><span>${esc(T('send'))}</span></button></footer>`, T('sheetT'))
    wrap.classList.add('sb-wrap')
    wrap.querySelector('.sb-pre').textContent = b.text
    const out = wrap.querySelector('.sb-result')
    const say = (tone, text, extra) => { out.dataset.tone = tone; out.innerHTML = `<span>${esc(text)}</span>${extra || ''}` }
    let busy = false, sent = false
    const label = (btn, text, icon) => { btn.querySelector('span').textContent = text; btn.querySelector('i').className = 'fa fa-' + icon }

    async function act(btn) {
      const kind = btn.dataset.sb
      if (kind === 'discord') { root.api.openExternal(INVITE); return }
      if (busy || (kind === 'send' && sent)) return
      busy = true
      btn.setAttribute('aria-disabled', 'true')
      const icon = kind === 'send' ? 'paper-plane' : 'file-arrow-down'
      label(btn, T(kind === 'send' ? 'sending' : 'saving'), 'circle-notch fa-spin')
      let r = null
      try { r = await (kind === 'send' ? root.api.support2Send() : root.api.support2Save()) } catch (e) { r = null }
      busy = false
      btn.removeAttribute('aria-disabled')
      label(btn, T(kind === 'send' ? 'send' : 'save'), icon)
      if (kind === 'save') {
        if (r && r.ok) say('ok', T('saved', { file: r.file }))
        else if (!r || r.reason !== 'cancelled') say('bad', T('saveFail'))
        return
      }
      if (r && r.ok) { sent = true; btn.disabled = true; label(btn, T('sentShort'), 'check'); say('ok', T('sent', { channel: r.channel })); return }
      const key = api.resultKey(r || { reason: 'offline' })
      say(key === 'r_no_ticket' || key === 'r_rate_limited' ? 'warn' : 'bad', T(key), key === 'r_no_ticket' ? `<button type="button" class="nt-sec sm" data-sb="discord"><i class="fa fa-arrow-up-right-from-square" aria-hidden="true"></i><span>${esc(T('openDiscord'))}</span></button>` : '')
    }
    wrap.addEventListener('click', e => { const btn = e.target.closest('[data-sb]'); if (btn && !btn.disabled) act(btn) })
    wrap.querySelector('[data-close].nt-sec').focus()
  }
})(typeof window !== 'undefined' ? window : globalThis)
