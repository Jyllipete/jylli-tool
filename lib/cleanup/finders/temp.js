'use strict'
// Folders in Temp that nothing has touched for a week. The quick "temporary files" item keeps anything that looks like your own file,
// so a stale working folder full of pictures or archives stays for ever. These are moved aside as a whole (restorable), never deleted.
const { DAY, j, lc, find, sum, within } = require('./common')

const STALE_DAYS = 7
const MIN_BYTES = 5 * 1048576
const SHADERS = /^(dxcache|glcache|nv_cache|d3dscache|shadercache|vkcache|programcache|nvidia corporation)$/i

async function run({ disk, env, covered, now }) {
  if (!env.TEMP) return []
  const temp = env.TEMP
  const { items } = await disk.children(temp, 5000)
  const stale = items.filter(c => c.dir && c.bytes > 0 && !c.unreadable && c.newest && now - c.newest > STALE_DAYS * DAY && !SHADERS.test(c.name)
    && !covered.some(r => !within(r, temp) && within(c.path, r)))
  if (!stale.length || sum(stale, 'bytes') < MIN_BYTES) return []
  return [find('temp', 'stale', {
    detail: { n: stale.length, days: STALE_DAYS }, bytes: sum(stale, 'bytes'), files: sum(stale, 'files'), paths: stale.sort((a, b) => b.bytes - a.bytes).map(c => c.path), handling: 'hold', preselected: true,
  })]
}

module.exports = { run, STALE_DAYS }
