'use strict'
// Text files that belong to games are rewritten in the encoding they came in, so a patch changes only what it says it changes.
//   utf16le  has a byte order mark (Unreal writes one when a file holds a letter outside plain ASCII)
//   utf8     the bytes are valid UTF-8
//   latin1   anything else (an ANSI file): every byte survives a read and a write, where reading it as UTF-8 would replace "ä"
const encodingOf = buf => {
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) return 'utf16le'
  return Buffer.from(buf.toString('utf8'), 'utf8').equals(buf) ? 'utf8' : 'latin1'
}

/** -> { text, encoding }. Throws like fs.readFileSync. */
function read(fs, file) {
  const buf = fs.readFileSync(file)
  const encoding = encodingOf(buf)
  return { text: buf.toString(encoding), encoding }
}

module.exports = { read, encodingOf }
