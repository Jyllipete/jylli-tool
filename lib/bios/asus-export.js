'use strict'
// Parser for the text file an ASUS BIOS saves with Ctrl+F2. NOT WRITTEN YET: the format is taken from a real export only, never guessed.
// While `ready` is false the import is not offered anywhere (service view: canImportAsus false).
// The parser, when added: parse(buffer) -> { ok: true, header: { board, biosVersion, date }, settings: [{ path: [], name, value }] }
// or { ok: false, error: 'asus_not_export' }. Serial numbers and other identifying lines are dropped here.
module.exports = { ready: false, parse: () => ({ ok: false, error: 'asus_not_export' }) }
