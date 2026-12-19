// The slice of Node's Buffer the bundled fixtures and lib/ use.
const enc = new TextEncoder()
const norm = e => String(e || 'utf8').toLowerCase().replace(/[-_]/g, '')
function bytes(s, e) {
  switch (norm(e)) {
    case 'base64': { const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/').replace(/[^A-Za-z0-9+/]/g, '')); return Uint8Array.from(bin, c => c.charCodeAt(0)) }
    case 'hex': return Uint8Array.from((s.match(/[0-9a-f]{2}/gi) || []), h => parseInt(h, 16))
    case 'latin1': case 'binary': case 'ascii': return Uint8Array.from(s, c => c.charCodeAt(0) & 255)
    case 'utf16le': case 'ucs2': { const out = new Uint8Array(s.length * 2); for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); out[2 * i] = c & 255; out[2 * i + 1] = c >> 8 } return out }
    default: return enc.encode(s)
  }
}
class Buffer extends Uint8Array {
  static from(v, e, len) {
    if (typeof v === 'string') { const b = bytes(v, e); return new Buffer(b.buffer, b.byteOffset, b.length) }
    if (v instanceof ArrayBuffer) return new Buffer(v, e || 0, len === undefined ? v.byteLength - (e || 0) : len)
    const out = new Buffer(v.length); out.set(v); return out
  }
  static alloc(n, fill) { const b = new Buffer(n); if (fill !== undefined) b.fill(typeof fill === 'string' ? fill.charCodeAt(0) : fill); return b }
  static allocUnsafe(n) { return new Buffer(n) }
  static isBuffer(v) { return v instanceof Buffer }
  static byteLength(s, e) { return typeof s === 'string' ? bytes(s, e).length : s.byteLength }
  static concat(list, total) {
    const n = total === undefined ? list.reduce((a, b) => a + b.length, 0) : total, out = new Buffer(n)
    let at = 0
    for (const b of list) { if (at >= n) break; out.set(b.subarray(0, n - at), at); at += b.length }
    return out
  }
  toString(e, start = 0, end = this.length) {
    const u = this.subarray(start, end)
    switch (norm(e)) {
      case 'base64': { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s) }
      case 'base64url': return this.toString('base64', start, end).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
      case 'hex': return Array.from(u, x => x.toString(16).padStart(2, '0')).join('')
      case 'latin1': case 'binary': return Array.from(u, x => String.fromCharCode(x)).join('')
      case 'ascii': return Array.from(u, x => String.fromCharCode(x & 127)).join('')
      case 'utf16le': case 'ucs2': { let s = ''; for (let i = 0; i + 1 < u.length; i += 2) s += String.fromCharCode(u[i] | (u[i + 1] << 8)); return s }
      default: return new TextDecoder('utf-8', { ignoreBOM: true }).decode(u)
    }
  }
  slice(a, b) { return this.subarray(a, b) }
  equals(o) { return this.length === o.length && this.every((x, i) => x === o[i]) }
  indexOf(v, from = 0, e) {
    if (typeof v === 'number') return super.indexOf(v, from)
    const n = typeof v === 'string' ? bytes(v, e) : v
    for (let i = from < 0 ? this.length + from : from; i + n.length <= this.length; i++) { let j = 0; while (j < n.length && this[i + j] === n[j]) j++; if (j === n.length) return i }
    return -1
  }
  includes(v, from, e) { return this.indexOf(v, from, e) !== -1 }
  copy(target, at = 0, start = 0, end = this.length) { const s = this.subarray(start, Math.min(end, start + target.length - at)); target.set(s, at); return s.length }
  get view() { return new DataView(this.buffer, this.byteOffset, this.byteLength) }
  readUInt8(o = 0) { return this[o] }
  readUInt16LE(o = 0) { return this.view.getUint16(o, true) }
  readUInt16BE(o = 0) { return this.view.getUint16(o) }
  readUInt32LE(o = 0) { return this.view.getUint32(o, true) }
  readUInt32BE(o = 0) { return this.view.getUint32(o) }
  readInt32LE(o = 0) { return this.view.getInt32(o, true) }
  writeUInt8(v, o = 0) { this[o] = v; return o + 1 }
  writeUInt16LE(v, o = 0) { this.view.setUint16(o, v, true); return o + 2 }
  writeUInt32LE(v, o = 0) { this.view.setUint32(o, v, true); return o + 4 }
  writeUInt32BE(v, o = 0) { this.view.setUint32(o, v); return o + 4 }
}
module.exports = { Buffer }
