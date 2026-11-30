// Removes personal details from anything that leaves the machine (stack traces, error text, paths, the support bundle).
// Removes the OS user name from paths.
function scrubPaths(str) {
  if (typeof str !== 'string') return str
  return str
    .replace(/[A-Za-z]:[\\/]+Users[\\/]+[^\\/\s'"`)]+/gi, 'C:\\Users\\<user>')
    .replace(/\/(?:Users|home)\/[^/\s'"`)]+/g, '/Users/<user>')
}

const escapeRx = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** A whole word, in any letter case; letters and digits of every language count as part of a word. */
const word = s => new RegExp('(?<![\\p{L}\\p{N}])' + escapeRx(s) + '(?![\\p{L}\\p{N}])', 'giu')

// Addresses that say nothing about the person: loopback, netmasks and the public DNS servers support needs to see.
const PUBLIC_IPS = new Set(['0.0.0.0', '127.0.0.1', '255.255.255.0', '255.255.255.255', '1.1.1.1', '1.0.0.1', '8.8.8.8', '8.8.4.4', '9.9.9.9', '149.112.112.112', '208.67.222.222', '208.67.220.220'])
const IPV4 = /(?<![\d.])(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?![\d]|\.\d)/g
const VERSION_BEFORE = /(?:version|versio|driver|ajuri|build|ver\.?|\bv)\s*[:=]?\s*$/i
// full or compressed IPv6; "]::Name" in PowerShell and clock times are not addresses
const IPV6 = /(?<![\w:\]])(?:(?:[0-9a-f]{1,4}:){7}[0-9a-f]{1,4}|(?:[0-9a-f]{1,4}:){1,7}:(?:[0-9a-f]{1,4}(?::[0-9a-f]{1,4}){0,6})?|::(?:[0-9a-f]{1,4}:){0,6}[0-9a-f]{1,4})(?:%[\w]+)?(?![\w:])/gi

/**
 * Everything the support bundle must never carry: names of the user and the PC, addresses (IP, MAC, e-mail), Discord and Windows account ids,
 * sign-in tokens and Wi-Fi names. who: { userName, hostName, networkNames: [Wi-Fi names to replace wherever they appear] }.
 */
function redact(str, who = {}) {
  if (typeof str !== 'string') return str
  let s = str
    .replace(/Bearer\s+[^\s'"]+/gi, 'Bearer <token>')
    .replace(/\bv2\.\d{5,25}\.\d{6,}\.[\w-]+/g, '<token>')
    .replace(/(?<![\w-])[\w-]{40,}\.[\w-]{40,}(?![\w-])/g, '<token>')
    // anchored at the start of a run, so a very long line is scanned once, not once per character
    .replace(/(?<![\p{L}\p{N}._%+-])[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.\p{L}{2,}/gu, '<email>')
    .replace(/\b(SSID\s*(?:name)?\s*[:=]\s*)[^\r\n]+/gi, '$1<ssid>')
    .replace(/(?<![0-9a-f:-])(?:[0-9a-f]{2}[:-]){7,}[0-9a-f]{2}(?![0-9a-f:-])/gi, '<id>')     // DHCP client ids and adapter ids (they contain the MAC)
    .replace(/(?<![0-9a-f:-])(?:[0-9a-f]{2}[:-]){5}[0-9a-f]{2}(?![0-9a-f:-])/gi, '<mac>')
    .replace(/\b(DNS[ -]Suffix[ .]*:[ \t]*)[^\s]+/gi, '$1<domain>')                          // the network's own domain name
    .replace(IPV6, '<ip>')
    .replace(IPV4, (ip, at, all) => (PUBLIC_IPS.has(ip) || VERSION_BEFORE.test(all.slice(Math.max(0, at - 16), at)) ? ip : '<ip>'))
    .replace(/\bS-1-5-21-[\d-]+/g, '<sid>')
    .replace(/(?<!\d)\d{17,20}(?!\d)/g, '<id>')
  // the longer name first: a PC is often called after its user ("PETE-PC")
  const names = [[who.hostName, '<pc>'], [who.userName, '<user>'], ...(who.networkNames || []).map(n => [n, '<ssid>'])].filter(([n]) => typeof n === 'string' && n.trim().length >= 2).sort((a, b) => b[0].length - a[0].length)
  for (const [n, tag] of names) s = s.replace(word(n.trim()), tag)
  return scrubPaths(s)
}

module.exports = { scrubPaths, redact }
