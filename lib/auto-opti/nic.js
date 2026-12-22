'use strict'
// Network adapter settings Auto-Optimize may switch off. By registry keyword (the same on every Windows language), never by the
// localised display name, only on the adapter that carries the default route, with the old value kept for Undo.

const SETS = {
  eee: ['*EEE', 'AdvancedEEE', 'EnableGreenEthernet', 'GreenEthernet'],
  irq: ['*InterruptModeration'],
  offloads: ['*LsoV2IPv4', '*LsoV2IPv6', '*TCPChecksumOffloadIPv4', '*TCPChecksumOffloadIPv6', '*UDPChecksumOffloadIPv4', '*UDPChecksumOffloadIPv6'],
}
const KEYWORDS = new Set(Object.values(SETS).flat())
const VALUE_OK = /^\d{1,4}$/
const psq = s => "'" + String(s).replace(/'/g, "''") + "'"

/** Reads each keyword, sets it to `to(keyword)` when it differs, and prints JJNIC:<keyword>|<before>|<after> for the ones the driver has. */
function script(adapter, keywords, values) {
  const pairs = keywords.filter(k => KEYWORDS.has(k)).map(k => `@{k=${psq(k)};v=${psq(values[k])}}`)
  return `$n = ${psq(adapter)}
function Get-JtProp($k) { Get-NetAdapterAdvancedProperty -Name ([WildcardPattern]::Escape($n)) -AllProperties -ErrorAction SilentlyContinue | Where-Object { $_.RegistryKeyword -eq $k } | Select-Object -First 1 }
foreach ($s in @(${pairs.join(',')})) {
  $p = Get-JtProp $s.k
  if (-not $p) { continue }
  $before = [string]($p.RegistryValue | Select-Object -First 1)
  if ($before -ne $s.v) {
    try { Set-NetAdapterAdvancedProperty -Name ([WildcardPattern]::Escape($n)) -RegistryKeyword ([WildcardPattern]::Escape($s.k)) -RegistryValue $s.v -ErrorAction Stop } catch {}
  }
  $after = [string]((Get-JtProp $s.k).RegistryValue | Select-Object -First 1)
  Write-Output ('JJNIC:' + $s.k + '|' + $before + '|' + $after)
}`
}

function parse(out) {
  const rows = []
  for (const m of String(out || '').matchAll(/^JJNIC:([^|\r\n]+)\|([^|\r\n]*)\|([^|\r\n]*)\s*$/gm)) rows.push({ keyword: m[1], before: m[2].trim(), after: m[3].trim() })
  return rows
}

/** Journal undo handler. The journal is user-writable, so only the listed keywords and plain numbers are ever written. */
function handlers({ runPS }) {
  const valid = c => !!c && KEYWORDS.has(c.keyword) && typeof c.adapter === 'string' && c.adapter.length > 0 && c.adapter.length < 200
  const read = async (c, value) => parse((await runPS(script(c.adapter, [c.keyword], { [c.keyword]: value }), 30000)).out)[0]
  return {
    'nic-prop': {
      read: async c => {
        if (!valid(c)) return { unknown: true }
        const r = await runPS(`Get-NetAdapterAdvancedProperty -Name ([WildcardPattern]::Escape(${psq(c.adapter)})) -AllProperties -EA SilentlyContinue | Where-Object { $_.RegistryKeyword -eq ${psq(c.keyword)} } | ForEach-Object { 'JJV:' + ($_.RegistryValue | Select-Object -First 1) }`, 15000)
        const m = /JJV:(\d+)/.exec(String(r.out || ''))
        return m ? { exists: true, value: m[1] } : { unknown: true }
      },
      restore: async c => {
        const want = String((c && c.before && c.before.value) == null ? '' : c.before.value)
        if (!valid(c) || !VALUE_OK.test(want)) return false
        const r = await read(c, want)
        return !!r && r.after === want
      },
    },
  }
}

module.exports = { SETS, KEYWORDS, script, parse, handlers }
