'use strict'
// Boot-scan scenes for `npm run preview -- --boot [--bt-state first|returning|changed|slow|fail|hybrid|threads|nogl|game]`.
// Plays the same spec-progress events main.js sends (cached, game, admin, part, verified), on a timeline, then answers getSystemInfo.
const { sysInfo } = require('./fixtures')
const Fp = require('../../lib/sysinfo/fingerprint')
const sleep = ms => new Promise(r => setTimeout(r, ms))

const BASE = Object.assign({}, sysInfo, {
  board: 'ASUSTeK COMPUTER INC. ROG STRIX B650-A', biosVersion: '3010', osBuild: '26200', sticks: [16, 16], cpuThreads: 16, cpuPhysical: 8,
  diskModel: 'Samsung SSD 990 PRO 2TB', ramUsableGB: 31,
})

const PARTS = {
  display: ['displayRes', 'displayRefresh'], cpu: ['cpu', 'cpuSpeed', 'cpuCores', 'cpuThreads', 'cpuPhysical'], ram: ['ramGB', 'ramSpeed', 'ramType', 'ramSpec', 'sticks'],
  gpu: ['gpu', 'vramMB', 'gpuDriver'], board: ['board', 'biosVersion'], os: ['osCaption', 'osBuild', 'isLaptop'], disk: ['diskModel', 'diskType', 'nvme', 'diskUsedGB', 'diskTotalGB'],
}
const FAST = { display: 60, cpu: 350, ram: 370, gpu: 420, board: 430, os: 440, disk: 650 }
const COLD = { display: 80, cpu: 700, ram: 720, gpu: 800, board: 810, os: 820, disk: 1100 }
const SLOW = { display: 80, cpu: 800, ram: 1500, gpu: 2400, board: 13000, os: 13500, disk: 14500 }

async function handle(name, args, sender, ctx) {
  if (name !== 'getSystemInfo' || !ctx.bt) return undefined
  const send = d => { try { sender.send('mock-event', 'onSpecProgress', d) } catch { /* window gone */ } }
  const state = ctx.bt
  let live = Object.assign({}, BASE), t = COLD, prev = null
  if (state === 'returning' || state === 'changed' || state === 'game') {
    prev = Object.assign({ specV: Fp.SPEC_V }, BASE)
    if (state === 'changed') live = Object.assign({}, BASE, { ramGB: 64, ramUsableGB: 63, sticks: [32, 32] })
    t = FAST
    send({ cached: true, info: prev, signature: Fp.signature(prev), savedAt: Date.now() - 86400000 * 2 })
  }
  if (state === 'slow') t = SLOW
  if (state === 'hybrid') live = Object.assign(live, { cpu: '13th Gen Intel(R) Core(TM) i7-13700H', cpuThreads: 20, cpuPhysical: 14, gpu: 'NVIDIA GeForce RTX 4060 Laptop GPU', vramMB: 8188, sticks: [8, 8], ramGB: 16, isLaptop: true, displayRefresh: 144 })
  if (state === 'threads') live = Object.assign(live, { cpu: 'AMD Ryzen Threadripper PRO 7985WX 64-Cores', cpuThreads: 128, cpuPhysical: 64, sticks: [32, 32, 32, 32, 32, 32, 32, 32], ramGB: 256, gpu: 'NVIDIA GeForce RTX 5090', vramMB: 32607, displayRefresh: 360 })
  if (state === 'fail') live = Object.assign(live, { gpu: 'Detecting…', vramMB: 0, displayRes: '', displayRefresh: 0, board: '', biosVersion: '' })
  send({ game: state === 'game' })
  sleep(t.cpu - 40).then(() => send({ admin: true, isAdmin: state !== 'hybrid' }))
  for (const [part, at] of Object.entries(t)) {
    const data = Object.fromEntries(PARTS[part].filter(k => live[k] !== undefined).map(k => [k, live[k]]))
    const gone = state === 'fail' && (part === 'display' || part === 'board' || part === 'gpu')
    sleep(at).then(() => send({ part, data: gone ? null : data }))
  }
  await sleep(t.disk + 60)
  const info = Object.assign({}, live, { isAdmin: state !== 'hybrid', specV: Fp.SPEC_V, signature: Fp.signature(live), changes: prev ? Fp.diff(prev, live) : [], remembered: !!prev })
  send({ verified: true, signature: info.signature, changes: info.changes, info })
  await sleep(1500)   // the network facts come after the hardware
  return info
}

module.exports = { handle }
