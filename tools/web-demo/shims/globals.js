// Injected by build.js wherever bundled code names these Node globals.
export { Buffer } from './buffer.js'
const t = () => performance.now()
function hrtime(prev) {
  const ms = t()
  let s = Math.floor(ms / 1000), ns = Math.floor((ms % 1000) * 1e6)
  if (prev) { s -= prev[0]; ns -= prev[1]; if (ns < 0) { s--; ns += 1e9 } }
  return [s, ns]
}
hrtime.bigint = () => BigInt(Math.floor(t() * 1e6))
export const process = { env: {}, platform: 'win32', arch: 'x64', pid: 4242, argv: [], versions: { node: '24.0.0' }, hrtime, nextTick: (f, ...a) => queueMicrotask(() => f(...a)), cwd: () => 'C:\\JylliTool', on () {}, once () {}, emit () {}, memoryUsage: () => ({ rss: 0, heapUsed: 0 }), uptime: () => t() / 1000, kill () {} }
export const setImmediate = (f, ...a) => setTimeout(f, 0, ...a)
