// Support bundle answers for the browser preview: the REAL lib/support/bundle on a made-up PC. ?sb= on /app: ok | noticket | signedout | offline
const B = require('../../lib/support/bundle')
const now = Date.now()
function respond(name, args, ctx) {
  const state = ctx.sb || 'ok'
  const signedIn = state !== 'signedout'
  switch (name) {
    case 'support2Build': {
      const input = { appVersion: '1.6.3', now, lang: ctx.lang, who: { userName: 'Player', hostName: 'PLAYER-PC' }, system: { winVer: 'Windows 11 (Build 26200)', cpu: 'AMD Ryzen 7 7800X3D', ram: '32 GB', gpu: 'NVIDIA GeForce RTX 4070', admin: true, isLaptop: false, isWifi: false, hasFiveM: true, uptimeHours: 5.2 },
        account: { premium: ctx.premium, signedIn }, diagnostics: { takenAt: now - 86400000, mode: 'quick', score: 82, findings: [{ id: 'xmp-off', severity: 'high' }, { id: 'disk-space', severity: 'low', freeGB: 12 }] },
        fixRuns: { 'fix-audio': { ts: now - 3600000, status: 'ok' } }, journal: [{ ts: now - 600000, action: 'apply', tweakId: 'game-dvr', via: 'manual', changes: [{ kind: 'reg', key: 'HKCU\\Software', name: 'GameDVR_Enabled', before: { exists: true, value: 1 }, after: { exists: true, value: 0 } }] }],
        settings: { language: ctx.lang, theme: 'default' }, activity: Array.from({ length: 80 }, (_, i) => new Date(now - (80 - i) * 60000).toISOString() + ' info Opened C:\\Users\\Player\\AppData from PLAYER-PC at 192.168.1.20') }
      return { ok: true, ...B.build(input), signedIn }
    }
    case 'support2Save': return { ok: true, file: 'jylli-tool-support-2026-11-30.txt' }
    case 'support2Send': return state === 'noticket' ? { ok: false, reason: 'no_ticket' } : state === 'offline' ? { ok: false, reason: 'offline' } : { ok: true, channel: 'tiketti-0042' }
    default: return undefined
  }
}
module.exports = { respond }
