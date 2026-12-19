// Synchronous sha1 / sha256 and random bytes, for ids and file hashes inside the fake PC.
const { Buffer } = require('./buffer')
const K = [], H256 = []
for (let n = 2; K.length < 64; n++) {
  let prime = true
  for (let d = 2; d * d <= n; d++) if (n % d === 0) { prime = false; break }
  if (!prime) continue
  if (H256.length < 8) H256.push((Math.sqrt(n) % 1 * 2 ** 32) >>> 0)
  K.push((Math.cbrt(n) % 1 * 2 ** 32) >>> 0)
}
const rol = (x, n) => (x << n) | (x >>> (32 - n)), ror = (x, n) => (x >>> n) | (x << (32 - n))
function blocks(data) {
  const len = data.length, n = (((len + 8) >> 6) + 1) * 16, w = new Int32Array(n)
  for (let i = 0; i < len; i++) w[i >> 2] |= data[i] << (24 - (i % 4) * 8)
  w[len >> 2] |= 0x80 << (24 - (len % 4) * 8)
  w[n - 2] = Math.floor(len / 0x20000000); w[n - 1] = len * 8
  return w
}
function sha1(data) {
  const m = blocks(data), h = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0], w = new Int32Array(80)
  for (let o = 0; o < m.length; o += 16) {
    let [a, b, c, d, e] = h
    for (let i = 0; i < 80; i++) {
      w[i] = i < 16 ? m[o + i] : rol(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1)
      const f = i < 20 ? (b & c) | (~b & d) : i < 40 ? b ^ c ^ d : i < 60 ? (b & c) | (b & d) | (c & d) : b ^ c ^ d
      const t = (rol(a, 5) + f + e + w[i] + [0x5a827999, 0x6ed9eba1, 0x8f1bbcdc, 0xca62c1d6][(i / 20) | 0]) | 0
      e = d; d = c; c = rol(b, 30); b = a; a = t
    }
    ;[a, b, c, d, e].forEach((v, i) => { h[i] = (h[i] + v) | 0 })
  }
  return h
}
function sha256(data) {
  const m = blocks(data), h = H256.map(x => x | 0), w = new Int32Array(64)
  for (let o = 0; o < m.length; o += 16) {
    let [a, b, c, d, e, f, g, k] = h
    for (let i = 0; i < 64; i++) {
      w[i] = i < 16 ? m[o + i] : (w[i - 16] + (ror(w[i - 15], 7) ^ ror(w[i - 15], 18) ^ (w[i - 15] >>> 3)) + w[i - 7] + (ror(w[i - 2], 17) ^ ror(w[i - 2], 19) ^ (w[i - 2] >>> 10))) | 0
      const t1 = (k + (ror(e, 6) ^ ror(e, 11) ^ ror(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0
      const t2 = ((ror(a, 2) ^ ror(a, 13) ^ ror(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0
      k = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0
    }
    ;[a, b, c, d, e, f, g, k].forEach((v, i) => { h[i] = (h[i] + v) | 0 })
  }
  return h
}
function createHash(alg) {
  const fn = { sha1, sha256 }[String(alg).toLowerCase()]
  if (!fn) throw new Error('demo crypto: ' + alg + ' is not available')
  const parts = []
  const h = {
    update(x, e) { parts.push(typeof x === 'string' ? Buffer.from(x, e) : Buffer.from(x)); return h },
    digest(e) { const out = Buffer.alloc(alg === 'sha1' ? 20 : 32); fn(Buffer.concat(parts)).forEach((v, i) => out.writeUInt32BE(v >>> 0, i * 4)); return e ? out.toString(e) : out },
  }
  return h
}
const randomBytes = n => Buffer.from(crypto.getRandomValues(new Uint8Array(n)))
module.exports = { createHash, randomBytes, randomUUID: () => crypto.randomUUID(), randomInt: (a, b) => (b === undefined ? Math.floor(Math.random() * a) : a + Math.floor(Math.random() * (b - a))) }
