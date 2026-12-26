'use strict'
// download(url, file): https only, a few redirects, a size cap. The caller checks what arrived (hash or signature).
const fs = require('fs')
const https = require('https')

const MAX_BYTES = 30 * 1024 * 1024

function download(url, file, hops = 3) {
  return new Promise((resolve, reject) => {
    if (!/^https:\/\//i.test(url)) return reject(new Error('not-https'))
    const req = https.get(url, { headers: { 'User-Agent': 'jylli-tool' } }, res => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && hops > 0) {
        res.resume()
        return resolve(download(new URL(res.headers.location, url).href, file, hops - 1))
      }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error('http-' + res.statusCode)) }
      const out = fs.createWriteStream(file)
      let got = 0
      res.on('data', d => { got += d.length; if (got > MAX_BYTES) req.destroy(new Error('too-big')) })
      res.on('error', reject)
      res.on('aborted', () => reject(new Error('aborted')))
      out.on('error', reject)
      out.on('finish', () => out.close(() => (res.complete ? resolve() : reject(new Error('cut-short')))))
      res.pipe(out)
    })
    req.setTimeout(30000, () => req.destroy(new Error('timeout')))
    req.on('error', reject)
  })
}

module.exports = download
