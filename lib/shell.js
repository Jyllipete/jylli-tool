const { execFile } = require('child_process')

// Windows PowerShell and the console tools write in the old OEM code page, while Node reads UTF-8: without these, "Järvi" arrives as
// "J\uFFFDrvi" (in a user folder, a game path, a registry value the journal later writes back).
const PS_UTF8 = 'try{[Console]::OutputEncoding=New-Object Text.UTF8Encoding($false)}catch{}\n'
const CMD_UTF8 = 'chcp 65001>nul & '

/** The argument list of a powershell.exe run with the encoding line put in front of its -Command script. */
function utf8Args(exe, args) {
  if (!/(^|[\\/])(powershell|pwsh)(\.exe)?$/i.test(String(exe))) return args
  const i = args.findIndex(a => /^-command$/i.test(String(a)))
  return i >= 0 && args[i + 1] != null ? args.map((a, k) => (k === i + 1 ? PS_UTF8 + a : a)) : args
}

/**
 * Runs an executable with an ARGUMENT ARRAY — no shell, so renderer-derived values cannot be interpreted as commands.
 * Resolves { ok, out, err, code } and never rejects.
 */
function runFile(exe, args = [], { timeout = 30000, cwd } = {}) {
  return new Promise(resolve => {
    execFile(exe, utf8Args(exe, args), { windowsHide: true, timeout, cwd, maxBuffer: 8 * 1024 * 1024 }, (error, stdout, stderr) => {
      resolve({
        ok: !error,
        out: String(stdout || '').trim(),
        err: String(stderr || '').trim(),
        code: error ? (typeof error.code === 'number' ? error.code : 1) : 0,
      })
    })
  })
}

/** PowerShell -EncodedCommand payload: the script text is passed as base64, so quoting can never break out of it. */
const psEncoded = script => Buffer.from(PS_UTF8 + script, 'utf16le').toString('base64')

module.exports = { runFile, psEncoded, utf8Args, PS_UTF8, CMD_UTF8 }
