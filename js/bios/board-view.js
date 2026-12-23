'use strict'
// The board map: a schematic of what the firmware tables list (processor, memory slots, PCIe and M.2 slots). It shows which slots exist and
// are in use; it does not claim to show where they sit on the board. Colour is never the only signal: every slot carries its words.
;(function (root) {
  const P = root.JylliBiosPure

  function html(board, ctx) {
    const { T, esc } = ctx
    if (!board) return ''
    const used = s => (s.used === true ? T('slotUsed') : s.used === false ? T('slotEmpty') : T('slotUnknown'))
    const cpu = board.cpu
    const cpuBox = cpu ? `<div class="bs-cpu"><span class="bs-k">${esc(T('boardProcessor'))}</span><b>${esc(cpu.name)}</b><span>${esc([cpu.socket, cpu.cores ? T('coresThreads', { c: cpu.cores, t: cpu.threads }) : ''].filter(Boolean).join(' · '))}</span></div>` : ''
    const mem = board.memory.length ? `<div class="bs-part"><span class="bs-k">${esc(T('boardMemory'))}${board.maxMemoryGB ? ` <i>${esc(T('memoryMax', { n: board.maxMemoryGB }))}</i>` : ''}</span>
      <ul class="bs-dimms">${board.memory.map(m => `<li class="bs-dimm" data-used="${m.mb ? 1 : 0}">
        <b>${esc(m.mb ? P.gb(m.mb) + ' GB' : T('slotEmpty'))}</b>
        <span>${esc(m.mb ? [m.type, m.mt ? m.mt + ' MT/s' : ''].filter(Boolean).join(' · ') : m.name)}</span>
        <small>${esc([m.channel ? T('channel', { c: m.channel }) : '', m.mb ? m.name : ''].filter(Boolean).join(' · '))}</small></li>`).join('')}</ul></div>` : ''
    const slot = (s, extra) => `<li class="bs-slot ${extra || ''}" data-used="${s.used ? 1 : 0}" style="--w:${Math.max(1, Math.min(16, s.lanes || 1))}">
        <span class="bs-slot-n mono">${esc(s.name || 'PCIe')}</span>
        <span class="bs-slot-m">${esc([s.gen ? 'Gen ' + s.gen : '', s.lanes ? 'x' + s.lanes : ''].filter(Boolean).join(' '))}</span>
        <span class="bs-slot-h">${esc(s.holds || (s.wifi && s.used ? T('slotWifi') : used(s)))}</span></li>`
    const pcie = board.pcie.length ? `<div class="bs-part"><span class="bs-k">${esc(T('boardPcie'))}</span><ul class="bs-slots">${board.pcie.map(s => slot(s)).join('')}</ul></div>` : ''
    const m2 = board.m2.length ? `<div class="bs-part"><span class="bs-k">${esc(T('boardM2'))}</span><ul class="bs-slots bs-m2">${board.m2.map(s => slot(s, 'm2')).join('')}</ul></div>` : ''
    if (!cpuBox && !mem && !pcie && !m2) return ''
    return `<div class="bs-map">${cpuBox}${mem}${pcie}${m2}</div>`
  }

  root.JylliBiosBoard = { html }
})(typeof window !== 'undefined' ? window : globalThis)
