// Only used to draw the fake startup icons: stored (uncompressed) deflate is enough for a PNG.
const { Buffer } = require('./buffer')
function deflateSync(raw) {
  const parts = [Buffer.from([0x78, 0x01])]
  for (let at = 0; at === 0 || at < raw.length; at += 65535) {
    const n = Math.min(65535, raw.length - at)
    parts.push(Buffer.from([at + n >= raw.length ? 1 : 0, n & 255, n >> 8, ~n & 255, (~n >> 8) & 255]), Buffer.from(raw.subarray(at, at + n)))
  }
  let a = 1, b = 0
  for (const x of raw) { a = (a + x) % 65521; b = (b + a) % 65521 }
  const sum = Buffer.alloc(4); sum.writeUInt32BE(((b << 16) | a) >>> 0)
  return Buffer.concat([...parts, sum])
}
module.exports = { deflateSync }
