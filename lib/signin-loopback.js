// The last step of a Discord sign-in happens on this computer (jylli-bot docs/sign-in-hardening.md). The bot sends the
// browser to a one-use listener here with a one-time claim; the session is handed out only for that claim together with
// a verifier that never leaves this process. Someone who sends another person a sign-in link therefore gets nothing.
const crypto = require('crypto')
const http = require('http')

const HEX48 = /^[0-9a-f]{48}$/

/**
 * Listens on 127.0.0.1 (nowhere else) on a free port.
 * `onClaim` is called once, when the browser has come back.
 * -> { port, challenge, verifier, claim(), close(), closed() }. Rejects when it cannot listen.
 */
function openLoopback({ botUrl, timeoutMs, onClaim }) {
  const verifier = crypto.randomBytes(32).toString('hex')
  let claim = null, open = false, timer = null

  const server = http.createServer((req, res) => {
    const port = server.address() && server.address().port
    const refuse = code => { res.writeHead(code, { Connection: 'close' }); res.end() }
    // the Host check keeps a web page from reaching the listener through a name that resolves here
    if (req.method !== 'GET' || req.headers.host !== `127.0.0.1:${port}`) return refuse(404)
    let url
    try { url = new URL(req.url, `http://127.0.0.1:${port}`) } catch { return refuse(404) }
    const got = url.searchParams.get('claim'), page = url.searchParams.get('page')
    if (url.pathname !== '/done' || claim || !HEX48.test(got || '') || !HEX48.test(page || '')) return refuse(404)
    claim = got
    res.writeHead(302, { Location: `${botUrl}/v2/auth/done?page=${page}`, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', Connection: 'close' })
    res.end(() => close())
    if (onClaim) { try { onClaim() } catch { /* the poll still collects the result */ } }
  })

  function close() {
    if (timer) { clearTimeout(timer); timer = null }
    if (!open) return
    open = false
    server.close()
  }

  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      open = true
      server.removeListener('error', reject)
      server.on('error', () => close())
      timer = setTimeout(close, timeoutMs)
      if (timer.unref) timer.unref()
      resolve({
        port: server.address().port, verifier, challenge: crypto.createHash('sha256').update(verifier).digest('hex'),
        claim: () => claim, close, closed: () => !open,
      })
    })
  })
}

module.exports = { openLoopback }
