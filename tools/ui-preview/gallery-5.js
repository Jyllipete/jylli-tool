// Design 5 gallery: every component in every state (spec section 6), under any theme, scheme and language.
// Query: ?theme=<id>&scheme=dark|light&lang=fi|en. Harness: --file tools/ui-preview/gallery-5.html --query "theme=fern&scheme=light"
'use strict'
const U = window.JylliUI, D = window.JylliThemeData
const q = new URLSearchParams(location.search)
const st = { theme: D.ids.includes(q.get('theme')) ? q.get('theme') : 'jylli', scheme: q.get('scheme') === 'light' ? 'light' : 'dark', lang: q.get('lang') === 'en' ? 'en' : 'fi' }
const t = (fi, en) => (st.lang === 'en' ? en : fi)
const esc = U.esc

function apply() {
  const r = document.documentElement
  if (st.theme === 'jylli') delete r.dataset.theme; else r.dataset.theme = st.theme
  r.dataset.scheme = st.scheme
  r.lang = st.lang; window.currentLang = st.lang
  document.getElementById('gl-tag').textContent = `${st.theme} · ${st.scheme} · ${st.lang}`
  render()
}

const line = (k, html) => `<div class="gl-line"><span class="gl-k">${esc(k)}</span>${html}</div>`
const sec = (title, body) => `<section class="gl-sec"><h2 class="jy-h2">${esc(title)}</h2>${body}</section>`

function render() {
  const sel = document.getElementById('gl-theme')
  sel.innerHTML = D.themes.map(x => `<option value="${x.id}"${x.id === st.theme ? ' selected' : ''}>${esc(x.name[st.lang])}</option>`).join('')
  document.getElementById('gl-scheme').innerHTML = U.segmented([{ id: 'dark', label: t('Tumma', 'Dark') }, { id: 'light', label: t('Vaalea', 'Light') }], st.scheme, { label: 'scheme' })
  document.getElementById('gl-lang').innerHTML = U.segmented([{ id: 'fi', label: 'Suomi' }, { id: 'en', label: 'English' }], st.lang, { label: 'lang' })

  const toks = ['bg', 'layer', 'card', 'raised', 'hover', 'sunken', 'line', 'line-strong', 't1', 't2', 't3', 'accent', 'accent-hover', 'accent-press', 'accent-soft', 'accent-text', 'focus', 'ok', 'warn', 'danger', 'info', 'chart1', 'chart2', 'grad']
  const B = (label, o) => U.button(Object.assign({ label }, o))
  const out = [
    sec(t('Värit', 'Tokens'), `<div class="gl-tok">${toks.map(k => `<div><div class="gl-sw tk-${k}"></div>--j-${k}</div>`).join('')}</div>`),
    sec(t('Typografia', 'Type'), `<div class="jy-card jy-stack">
      <div class="jy-display">40 Display</div><div class="jy-h1">28 ${t('Sivun otsikko', 'Page title')}</div><div class="jy-h2">20 ${t('Osion otsikko', 'Section title')}</div>
      <div class="jy-h3">16 ${t('Kortin otsikko', 'Card title')}</div><div>14 ${t('Leipäteksti: tietokoneesi on hyvin asetettu pelaamiseen.', 'Body: your PC is set up well for games.')}</div>
      <div class="jy-t2">13 ${t('Toissijainen teksti', 'Secondary text')}</div><div class="jy-small jy-t3">12 ${t('Pienin koko', 'Smallest size')}</div>
      <div class="jy-mono">HKLM\\SYSTEM\\CurrentControlSet\\Control\\PriorityControl  Win32PrioritySeparation  2 → 38</div>
      <div class="jy-num">CPU 14 % · 1 234,5 ms · 165 FPS</div></div>`),
    sec(t('Painikkeet', 'Buttons'), [
      ...['primary', 'secondary', 'subtle', 'danger', 'ink'].map(v => line(v, ['', 'hover', 'press', 'focus'].map(f => B(f || t('Oletus', 'Default'), { variant: v === 'secondary' ? null : v, force: f || null, icon: v === 'danger' ? 'delete' : null })).join('') + B(t('Ei käytössä', 'Disabled'), { variant: v === 'secondary' ? null : v, disabled: true }) + B(t('Käynnissä', 'Busy'), { variant: v === 'secondary' ? null : v, busy: true, disabled: true }))),
      line(t('koot', 'sizes'), B(t('Optimoi nyt', 'Optimize now'), { variant: 'primary', size: 'lg', icon: 'flash' }) + B(t('Asetukset', 'Settings'), { iconOnly: true, icon: 'settings', variant: 'subtle' }) + B(t('Lisää', 'More'), { iconOnly: true, icon: 'more_horizontal' })),
    ].join('')),
    sec(t('Kytkimet ja valinnat', 'Switches and choices'), [
      ...['on', 'off', 'mixed', 'locked', 'drifted', 'unavailable', 'busy'].map(s => line(s, U.toggle({ state: s, on: s === 'locked' || s === 'busy', label: s, reason: s === 'unavailable' ? t('Ei tueta tällä näytönohjaimella', 'Not supported on this GPU') : null }) + (s === 'off' ? U.toggle({ state: 'off', label: 'focus', force: 'focus' }) + U.toggle({ state: 'off', label: 'hover', force: 'hover' }) : ''))),
      line('checkbox', U.checkbox({ label: t('Valittu', 'Checked'), checked: true }) + U.checkbox({ label: t('Ei valittu', 'Unchecked') }) + U.checkbox({ label: t('Osittain', 'Mixed'), mixed: true }) + U.checkbox({ label: t('Ei käytössä', 'Disabled'), disabled: true })),
      line('segmented', U.segmented([{ id: 'r', label: t('Suositellut', 'Recommended') }, { id: 'a', label: t('Käytössä', 'Applied') }, { id: 'all', label: t('Kaikki', 'All') }], 'a')),
      line('tabs', U.tabs([{ id: 'a', label: 'Windows' }, { id: 'b', label: t('Suoritin ja muisti', 'CPU & Memory'), count: 4 }, { id: 'c', label: t('Näytönohjain', 'GPU'), premium: true }, { id: 'd', label: t('Verkko', 'Network') }], 'b')),
      line('index', U.index([{ id: 'x1', label: t('Suositellut', 'Recommended'), count: 6 }, { id: 'x2', label: t('Käytössä', 'Applied'), count: 12 }, { id: 'x3', label: t('Lisäasetukset', 'Advanced') }], 'x1')),
    ].join('')),
    sec(t('Kentät', 'Fields'), `<div class="jy-grid jy-g4">${[
      U.search({ placeholder: t('Hae tai siirry…', 'Search or jump to…'), kbd: 'Ctrl K' }),
      U.field({ label: t('Täytetty', 'Filled'), value: 'C:\\Games\\FiveM' }),
      U.field({ label: t('Virhe', 'Error'), value: '0x1G', error: t('Anna luku väliltä 0–255', 'Enter a number from 0 to 255') }),
      U.field({ label: t('Ei käytössä', 'Disabled'), value: '165', disabled: true }),
    ].join('')}</div>`),
    sec(t('Sirut', 'Chips'), line('kind', ['risk-low', 'risk-medium', 'risk-expert', 'restart', 'premium', 'example'].map(k => U.chip({ kind: k })).join('')) + line('tone', U.chip({ text: t('Neutraali', 'Neutral') }) + ['ok', 'warn', 'danger', 'info'].map(x => U.chip({ tone: x, text: x })).join('') + U.chip({ tone: 'accent', icon: 'sparkle', text: t('Uusi', 'New') }))),
    sec(t('Navigaatio', 'Navigation'), `<div class="jy-grid jy-g3"><div class="jy-stack">${[
      U.navItem({ icon: 'home', label: t('Koti', 'Home'), current: true }),
      U.navItem({ icon: 'gauge', label: t('Optimoi', 'Optimize'), force: 'hover' }),
      U.navItem({ label: 'Windows', child: true, current: true }),
      U.navItem({ label: t('Verkko', 'Network'), child: true }),
      U.navItem({ icon: 'games', label: t('Pelit', 'Gaming'), count: 3 }),
    ].join('')}</div><div class="jy-stack">${U.navItem({ icon: 'home', label: t('Koti', 'Home'), current: true, collapsed: true }) + U.navItem({ icon: 'broom', label: t('Siivous', 'Clean'), collapsed: true })}</div><div>${U.menu([{ icon: 'copy', label: t('Kopioi', 'Copy'), kbd: 'Ctrl C' }, { icon: 'open', label: t('Avaa kansio', 'Open folder'), force: 'hover' }, '-', { icon: 'delete', label: t('Poista', 'Delete'), tone: 'danger' }, { icon: 'lock_closed', label: t('Lukittu', 'Locked'), disabled: true }])}<div class="jy-section">${U.tooltip(t('Muutos peruutetaan Palauta-sivulta.', 'Undo this change from the Restore page.'))}</div></div></div>`),
    sec(t('Säätörivi', 'Tweak row'), `<div class="jy-list">${tweakRows().join('')}</div>`),
    sec(t('Ilmoitukset', 'Banners and toasts'), `<div class="jy-stack">${['info', 'ok', 'warn', 'danger'].map(x => U.banner({ tone: x, title: { info: t('Tietoa', 'Info'), ok: t('Valmis', 'Done'), warn: t('Huomio', 'Heads up'), danger: t('Virhe', 'Error') }[x], text: t('Windows palautti 2 asetusta päivityksen jälkeen.', 'Windows changed 2 settings back after an update.'), action: x === 'warn' ? { label: t('Näytä', 'Review') } : null })).join('')}
      <div class="jy-row">${U.toast({ tone: 'ok', text: t('3 muutosta otettu käyttöön', '3 changes applied'), undo: 'undo' })}${U.toast({ tone: 'warn', text: t('Peli käynnissä: odotetaan', 'Game running: waiting') })}${U.toast({ tone: 'info', text: t('Päivitys ladattu', 'Update downloaded') })}</div></div>`),
    sec(t('Vahvistukset', 'Confirmations'), `<div class="jy-grid jy-g2">
      <div class="gl-box"><div class="jy-scrim">${U.dialog({ tone: 'warn', title: t('Ota käyttöön 12 muutosta?', 'Apply 12 changes?'), text: t('Nämä muuttavat rekisteriä. Kaikki voi perua.', 'These change the registry. All can be undone.'), items: [t('Visuaaliset tehosteet', 'Visual effects'), t('Taustasovellukset', 'Background apps')], confirm: t('Ota käyttöön', 'Apply') })}</div></div>
      <div class="gl-box"><div class="jy-scrim">${U.dialog({ tone: 'danger', title: t('Poista 4 sovellusta?', 'Remove 4 apps?'), text: t('Tätä ei voi perua tältä sivulta.', 'This cannot be undone from this page.'), body: U.typedConfirm({ word: t('VAHVISTA', 'CONFIRM'), value: t('VAHV', 'CONF') }), confirm: t('Poista', 'Remove'), confirmDisabled: true })}</div></div>
      <div class="jy-card jy-stack">${line(t('tyhjä', 'empty'), U.typedConfirm({ word: t('VAHVISTA', 'CONFIRM') }))}${line(t('ei täsmää', 'mismatch'), U.typedConfirm({ word: t('VAHVISTA', 'CONFIRM'), value: t('vahvista', 'confirm') }))}${line(t('täsmää', 'matched'), U.typedConfirm({ word: t('VAHVISTA', 'CONFIRM'), value: t('VAHVISTA', 'CONFIRM') }))}</div>
      <div class="jy-card jy-stack">${['idle', 'holding', 'done', 'cancelled'].map(s => line(s, U.hold({ ms: 1200, state: s, label: t('Pidä: siivoa 2,4 Gt', 'Hold: clean 2.4 GB'), icon: 'broom' }))).join('')}${line(t('peruttava', 'reversible'), U.hold({ ms: 650, label: t('Pidä: ota käyttöön', 'Hold: apply') }))}${line(t('vaarallinen', 'danger'), U.hold({ ms: 1200, variant: 'danger', label: t('Pidä: poista', 'Hold: remove'), icon: 'delete' }))}</div>
    </div>`),
    sec(t('Paneeli', 'Sheet'), `<div class="gl-sheet">${U.sheet({ title: t('Tarkista ennen käyttöönottoa', 'Review before applying'), body: `<div class="jy-stack">${U.banner({ tone: 'info', text: t('Kaikki 3 muutosta voi perua.', 'All 3 changes can be undone.') })}<div class="jy-list">${tweakRows().slice(0, 2).join('')}</div></div>`, footer: U.button({ label: t('Peruuta', 'Cancel') }) + U.button({ label: t('Ota käyttöön 3', 'Apply 3'), variant: 'primary' }) })}</div>`),
    sec(t('Mittarit', 'Stats and charts'), `<div class="jy-grid jy-g4">
      <div class="jy-card">${U.stat({ label: 'CPU', icon: 'developer_board', value: '14', unit: '%', meter: 14 })}</div>
      <div class="jy-card">${U.stat({ label: t('Lämpötila', 'Temperature'), icon: 'temperature', value: '86', unit: '°C', meter: 86, tone: 'warn', state: 'stale' })}</div>
      <div class="jy-card">${U.stat({ label: t('Viive', 'Latency'), icon: 'pulse', value: null })}</div>
      <div class="jy-card">${U.stat({ label: 'FPS', icon: 'games', value: '165', example: true })}${U.sparkline([140, 152, 149, 160, 158, 165, 161, 170, 166, 165], { label: 'FPS' })}</div>
      <div class="jy-card">${chart()}<div class="jy-legend"><span><i></i>${t('Ennen', 'Before')}</span><span><i class="l2"></i>${t('Jälkeen', 'After')}</span></div></div>
    </div>`),
    sec(t('Listat ja taulukot', 'Lists and tables'), `<div class="jy-grid jy-g2"><div class="jy-list">
      <div class="jy-li-group">${t('Käynnistyksessä', 'At start-up')}</div>
      <div class="jy-li">${U.icon('window')}<span class="jy-grow">Discord</span>${U.chip({ tone: 'ok', text: t('Pieni vaikutus', 'Low impact') })}</div>
      <div class="jy-li" aria-selected="true">${U.icon('window')}<span class="jy-grow">Steam</span>${U.chip({ tone: 'warn', text: t('Suuri vaikutus', 'High impact') })}</div>
      <div class="jy-li is-hover">${U.icon('window')}<span class="jy-grow">OneDrive</span>${U.chip({ text: t('Ei mitattu', 'Not measured') })}</div>
    </div><table class="jy-table"><thead><tr><th>${t('Kohde', 'Target')}</th><th>${t('Koko', 'Size')}</th></tr></thead><tbody><tr><td>${t('Väliaikaistiedostot', 'Temporary files')}</td><td class="num">1,8 Gt</td></tr><tr><td>${t('Varjostinvälimuisti', 'Shader cache')}</td><td class="num">612 Mt</td></tr><tr><td>${t('Lokit', 'Logs')}</td><td class="num">${t('Ei mitattu', 'Not measured')}</td></tr></tbody></table></div>`),
    sec(t('Tilat', 'Empty, loading, error'), `<div class="jy-grid jy-g3"><div class="jy-card">${U.skeleton(4)}</div><div class="jy-card">${U.empty({ icon: 'history', title: t('Ei vielä muutoksia', 'No changes yet'), text: t('Muutokset näkyvät täällä, ja jokaisen voi perua.', 'Changes show up here, and each one can be undone.'), action: { label: t('Avaa Optimoi', 'Open Optimize'), variant: 'primary' } })}</div><div class="jy-card">${U.error({ title: t('Lukeminen epäonnistui', 'Could not read'), text: t('Palvelu ei vastannut. Mitään ei muutettu.', 'The service did not answer. Nothing was changed.'), retry: 'retry' })}</div></div>`),
    sec(t('Kuvakkeet', 'Icons'), `<div class="gl-icons">${JylliIcons.ids.map(n => `<div>${U.icon(n)}${esc(n)}</div>`).join('')}</div>`),
  ]
  document.getElementById('g').innerHTML = out.join('')
  U.hydrate(document.getElementById('g'))
  for (const h of document.querySelectorAll('.jy-hold[data-state="holding"]')) h.classList.add('is-mid')   // frozen mid-hold for the shot
  for (const h of document.querySelectorAll('.jy-hold[data-state="idle"]')) U.bindHold(h, () => {})
  for (const b of document.querySelectorAll('.jy-dialog .jy-typed')) { const btn = b.closest('.jy-dialog').querySelector('[data-act="jy-confirm"]'); U.bindTyped(b, btn) }
}

function tweakRows() {
  const ex = [{ label: t('Rekisteri', 'Registry'), path: 'HKCU\\Control Panel\\Desktop\\MenuShowDelay', before: '400', after: '0' }]
  const base = { icon: 'window', desc: t('Avaa valikot heti ilman 0,4 sekunnin viivettä.', 'Opens menus at once instead of after a 0.4 s delay.'), exact: ex, risk: 'low', undoable: true }
  return [
    U.tweakRow(Object.assign({}, base, { id: 'a', title: t('Valikot ilman viivettä · ei käytössä', 'Instant menus · off'), state: 'off' })),
    U.tweakRow(Object.assign({}, base, { id: 'b', title: t('Valikot ilman viivettä · käytössä', 'Instant menus · applied'), state: 'on', verified: true, when: t('3 pv sitten', '3 days ago'), open: true })),
    U.tweakRow(Object.assign({}, base, { id: 'c', title: t('Ajastin · palautunut', 'Timer · drifted'), state: 'drifted', risk: 'medium', restart: true })),
    U.tweakRow(Object.assign({}, base, { id: 'd', title: t('Näytönohjaimen ajoitus · Premium', 'GPU scheduling · Premium'), state: 'locked', premium: true })),
    U.tweakRow(Object.assign({}, base, { id: 'e', title: t('Resizable BAR · ei saatavilla', 'Resizable BAR · unavailable'), state: 'unavailable', reason: t('BIOS ei tue tätä', 'The BIOS does not support this'), risk: 'expert' })),
    U.tweakRow(Object.assign({}, base, { id: 'f', title: t('Virransäästö · odottaa', 'Power saving · staged'), state: 'staged' })),
    U.tweakRow(Object.assign({}, base, { id: 'g', title: t('Taustasovellukset · otetaan käyttöön', 'Background apps · applying'), state: 'applying', on: true })),
    U.tweakRow(Object.assign({}, base, { id: 'h', title: t('Palvelu · epäonnistui', 'Service · failed'), state: 'failed', reason: t('Käyttöoikeus evätty. Mitään ei muutettu.', 'Access denied. Nothing was changed.') })),
    U.tweakRow(Object.assign({}, base, { id: 'i', title: t('HPET · vaatii uudelleenkäynnistyksen', 'HPET · needs restart'), state: 'restart', risk: 'medium', restart: true, example: true, evidence: t('Microsoftin dokumentaatio', 'Microsoft documentation') })),
  ]
}

function chart() {
  const a = [42, 40, 44, 39, 41, 37, 38], b = [30, 28, 29, 27, 26, 27, 25]
  const pt = (v, i) => `${20 + i * 46},${110 - v * 2}`
  return `<svg class="jy-chart" viewBox="0 0 320 120" role="img" aria-label="chart"><line class="gl" x1="20" y1="30" x2="300" y2="30"/><line class="gl" x1="20" y1="70" x2="300" y2="70"/><line class="gl" x1="20" y1="110" x2="300" y2="110"/><polyline class="s1" points="${a.map(pt).join(' ')}"/><polyline class="s2" points="${b.map(pt).join(' ')}"/><text class="ax" x="2" y="34">40</text><text class="ax" x="2" y="74">20</text></svg>`
}

document.getElementById('gl-theme').addEventListener('change', e => { st.theme = e.target.value; apply() })
document.querySelector('.gl-bar').addEventListener('click', e => {
  const b = e.target.closest('.jy-seg button'); if (!b) return
  if (b.parentElement.getAttribute('aria-label') === 'scheme') st.scheme = b.dataset.id
  if (b.parentElement.getAttribute('aria-label') === 'lang') st.lang = b.dataset.id
  apply()
})
U.bind(document.getElementById('g'))
apply()
