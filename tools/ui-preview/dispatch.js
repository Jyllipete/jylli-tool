// The one place that decides which fixture answers an API call. Used by preview-main.js (Electron), serve.js (browser) and
// the website demo (tools/web-demo). `sender` only needs { id, send('mock-event', name, data), isDestroyed() }.
// Resolves to undefined when no fixture knows the call.
const { respond } = require('./fixtures')

module.exports = async function dispatch(name, args, sender, ctx) {
  let r
  if (/^ao[A-Z]/.test(name)) { r = await require('./auto-opti-preview').handle(name, args, sender, ctx); if (r !== undefined) return r }
  if (/^(pulse2|pulseGetPresets|pulseGetCoreLoads|pulseThermalAudit)/.test(name)) { r = await require('./pulse-fixture').handle(name, args, sender, ctx); if (r !== undefined) return r }
  if (name === 'getSystemInfo' && ctx.bt) { r = await require('./boot-fixture').handle(name, args, sender, ctx); if (r !== undefined) return r }
  if (/^(home2|journalList$|getMetricsHistory$|listSessions$|telemetrySubscribe$|telemetrySeries$)/.test(name)) { r = await require('./home-fixture').handle(name, args, sender, ctx); if (r !== undefined) return r }
  if (/^(cpumem2|getProcesses$|latencyBudget(Start|Stop)$|biosRamStress$|cpuzReadTimings$)/.test(name)) { r = await require('./cpumem-fixture').handle(name, args, sender, ctx); if (r !== undefined) return r }
  if (/^bios2/.test(name)) { r = await require('./bios-fixture').handle(name, args, sender, ctx); if (r !== undefined) return r }
  if (/^latency2/.test(name)) { r = await require('./latency-fixture').handle(name, args, sender, ctx); if (r !== undefined) return r }
  if (/^power2/.test(name)) { r = await require('./power-fixture').handle(name, args, sender, ctx); if (r !== undefined) return r }
  if (/^(gpu2|gpuPowerLimit)/.test(name)) { r = await require('./gpu-fixture').handle(name, args, sender, ctx); if (r !== undefined) return r }
  if (/^win2/.test(name)) { r = await require('./windows-fixture').handle(name, args, sender, ctx); if (r !== undefined) return r }
  if (/^(net2|netTopology$|getSpeedHistory$|benchmarkDns$|runSpeedTest$|runPingTestsV2$)/.test(name)) { r = await require('./network-fixture').handle(name, args, sender, ctx); if (r !== undefined) return r }
  if (/^fivem2/.test(name)) { r = await require('./fivem-fixture').handle(name, args, sender, ctx); if (r !== undefined) return r }
  if (ctx.up) {
    r = require('./update-fixture').respond(name, args, ctx); if (r !== undefined) return r
    if (name === 'loadSettings' || name === 'getSettings') return Object.assign({}, await respond(name, args, Object.assign({}, ctx, { st: ctx.st || 'full' })), ctx.th ? { theme: ctx.th } : {}, ctx.scheme ? { colorScheme: ctx.scheme } : {})
  }
  return respond(name, args, ctx)
}
