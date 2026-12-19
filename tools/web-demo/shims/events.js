class EventEmitter {
  constructor() { this._e = new Map() }
  on(n, f) { if (!this._e.has(n)) this._e.set(n, []); this._e.get(n).push(f); return this }
  once(n, f) { const g = (...a) => { this.off(n, g); f(...a) }; g.f = f; return this.on(n, g) }
  off(n, f) { const l = this._e.get(n); if (l) this._e.set(n, l.filter(x => x !== f && x.f !== f)); return this }
  emit(n, ...a) { const l = this._e.get(n); if (!l || !l.length) return false; for (const f of [...l]) f.apply(this, a); return true }
  removeAllListeners(n) { if (n === undefined) this._e.clear(); else this._e.delete(n); return this }
  addListener(n, f) { return this.on(n, f) }
  removeListener(n, f) { return this.off(n, f) }
  setMaxListeners() { return this }
}
module.exports = EventEmitter
module.exports.EventEmitter = EventEmitter
