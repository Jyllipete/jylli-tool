'use strict'
// Talks to JylliLook.exe over its pipe, starting it when needed. Replies come from a process that runs with less rights than
// the app, so they are treated as data: size-capped, parsed, and only used for display and for documents that are cleaned again.
const net = require('net')
const os = require('os')
const fs = require('fs')
const path = require('path')
const { spawn } = require('child_process')

const pipeName = user => 'JylliLook-' + String(user).replace(/[^\p{L}\p{Nd}]/gu, '_')
const MAX_REPLY = 1 << 21

function createClient({ exe, elevated = () => false, pipe = '\\\\.\\pipe\\' + pipeName(os.userInfo().username), connect = net.connect, start, timeoutMs = 20000 } = {}) {
  let sock = null, buf = '', seq = 0, opening = null
  const waiting = new Map()

  function drop(why) {
    const s = sock
    sock = null; buf = ''
    if (s) s.destroy()
    for (const w of waiting.values()) { clearTimeout(w.timer); w.reject(new Error(why)) }
    waiting.clear()
  }

  // An elevated app must not start the helper itself (it would be elevated too): Explorer starts it with the user's normal rights.
  const launch = start || (() => {
    if (!exe || !fs.existsSync(exe)) throw new Error('helper-missing')
    const child = elevated()
      ? spawn(path.join(process.env.SystemRoot || 'C:\\Windows', 'explorer.exe'), [exe], { detached: true, stdio: 'ignore' })
      : spawn(exe, ['--serve'], { detached: true, stdio: 'ignore' })
    child.on('error', () => {})
    child.unref()
  })

  const tryOnce = () => new Promise((resolve, reject) => {
    const s = connect(pipe)
    s.once('connect', () => resolve(s))
    s.once('error', reject)
  })

  async function open(mayStart) {
    let s
    try { s = await tryOnce() } catch (e) {
      if (!mayStart) throw e
      launch()
      for (let i = 0; !s; i++) {
        await new Promise(r => setTimeout(r, 250))
        try { s = await tryOnce() } catch (err) { if (i >= 24) throw new Error('helper-not-answering') }
      }
    }
    s.setEncoding('utf8')
    s.on('data', d => {
      buf += d
      if (buf.length > MAX_REPLY) return drop('reply-too-large')
      let i
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1)
        let j = null
        try { j = JSON.parse(line) } catch { return drop('bad-reply') }
        const w = j && waiting.get(j.id)
        if (w) { waiting.delete(j.id); clearTimeout(w.timer); w.resolve(j) }
      }
    })
    s.on('error', () => drop('pipe-error'))
    s.on('close', () => { if (sock === s) drop('pipe-closed') })
    sock = s
  }

  /** opts.start === false: only talk to a helper that is already running. */
  async function call(cmd, args = {}, opts = {}) {
    if (!sock) {
      if (!opening) opening = open(opts.start !== false).finally(() => { opening = null })
      await opening
    }
    const id = ++seq
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { waiting.delete(id); reject(new Error('timeout')); drop('timeout') }, timeoutMs)
      waiting.set(id, { resolve, reject, timer })
      sock.write(JSON.stringify({ ...args, cmd, id }) + '\n')
    })
  }

  return { call, close: () => drop('closed') }
}

module.exports = { createClient, pipeName }
