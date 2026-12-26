'use strict'
// The two small files Jylli Tool and the engine's script talk through. Whole numbers and fixed words only.
const L = require('./limits')

const CONTROL = 'jylli-control.txt'
const STATUS = 'jylli-status.txt'
const STATES = ['off', 'waiting', 'working', 'unsupported']

/** o: { on, ack, tpAck, values, beat }. Third person is written as off and zero unless it has its own consent. */
function format(o) {
  const v = L.clean(o.values)
  const tpOn = !!(o.tpAck && v.tpOn)
  const rows = {
    enable: o.on ? 1 : 0,
    ack: o.ack ? 1 : 0,
    fp: v.fp, zoom: v.zoom, aim: v.aim, veh: v.veh,
    tpOn: tpOn ? 1 : 0,
    tp: tpOn ? v.tp : 0,
    bars: v.bars ? 1 : 0,
    beat: o.beat | 0,
  }
  return Object.entries(rows).map(([k, x]) => `${k}=${x}`).join('\n') + '\n'
}

/** -> { state, beat } or null for a missing or half-written file. */
function parseStatus(text) {
  const m = /^state=(\w+)\r?\nbeat=(\d+)\r?\n/.exec(String(text || ''))
  return m && STATES.includes(m[1]) ? { state: m[1], beat: Number(m[2]) } : null
}

module.exports = { CONTROL, STATUS, STATES, format, parseStatus }
