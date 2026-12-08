'use strict'
// Old -> new mapping, generated from the inventory so every row is accounted for.
//   node tools/redesign/map-check.js          writes docs/redesign/01-mapping.md, exits 1 if any inventory row has no destination
// Inventory ids are unique per part only (A, B, C, D reuse numbers), so a row is keyed "A:INV-100".
// Decisions live in RULES: the first rule whose `h` matches the section heading wins. Phase 4 ticks rows off in PROGRESS.md.
const fs = require('fs')
const path = require('path')
const DIR = path.join(__dirname, '..', '..', 'docs', 'redesign')
const PARTS = { A: 'A-shell', B: 'B-optimize', C: 'C-gaming', D: 'D-clean-system' }

// [part, heading regex, destination in the new product, action, why]
const RULES = [
  ['A', /^1\. Window shell/, 'Shell: native title bar overlay, status bar, window frame', 'rebuild', 'Hand-drawn caption buttons give way to titleBarOverlay and Mica'],
  ['A', /^2\. Navigation model/, 'Shell: sidebar and route table (5 sections + Settings, max 2 levels)', 'rebuild', 'Old page ids and ALIASES stay, so deep links, banner and promo pipelines keep working'],
  ['A', /^3\. Command palette/, 'Palette (Ctrl K): pages, actions, settings and tweaks', 'rebuild', 'Adds the tweak index its tour already promises'],
  ['A', /^4\. Keyboard shortcuts/, 'One shortcut registry; shortcut sheet generated from it', 'merge', 'The sheet lists 7 of the real shortcuts today'],
  ['A', /^5\. Toasts, dialogs/, 'Component layer: Toast, Dialog, Confirm, Typed confirm, Hold', 'rebuild', 'One family; every friction step kept at its current strictness'],
  ['A', /^6\.1 Boot/, 'Boot screen (plain progress, no 3D)', 'rebuild', 'The rig is cut'],
  ['A', /^6\.2 Discord gate/, 'Gate screen (same states, new components)', 'rebuild', 'All 14 lock states kept'],
  ['A', /^6\.3 Arrival/, 'First launch flow', 'rebuild', 'Drops the stage; steps and consent kept'],
  ['A', /^6\.4 Tours/, 'First-use hints (1-2 per page) and Home "Next move"', 'merge', '24 tours become short hints; concierge and nudges feed Next move'],
  ['A', /^6\.5 Premium pitch/, 'Premium pitch (one layout) and Auto-Optimize flow', 'rebuild', 'One lock treatment; Auto-Optimize steps and Max gating unchanged'],
  ['A', /^6\.6 Dead leftovers/, 'Deleted', 'cut', 'No caller or no entry point'],
  ['A', /^7\. Tray/, 'Tray menu (EN and FI)', 'rebuild', 'Hard-coded English today'],
  ['A', /^8\. Sound/, 'Sound kept; share card rendered flat (no rig); analytics consent unchanged', 'rebuild', 'Share card depends on the rig'],
  ['A', /^9\. LANG/, 'LANG: dead groups removed (wizard, 201 keys), rest kept', 'cut', 'Dead keys only'],

  ['B', /^1\. Windows/, 'Optimize > Windows (area layout, TweakRow)', 'rebuild', 'wn-* copy of the kit goes; one anatomy for all areas'],
  ['B', /^2\. Quality of life/, 'Optimize > Windows, filter "Everyday"', 'merge', 'Four rows; one page, two filters'],
  ['B', /^3\. CPU & Memory/, 'Optimize > CPU & memory', 'rebuild', 'Lanes become sections; Lab stays Premium'],
  ['B', /^4\. GPU/, 'Optimize > Graphics', 'rebuild', 'Display keep/revert (15 s) kept'],
  ['B', /^5\. Power/, 'Optimize > Power (6 segments become sections)', 'rebuild', 'Depth 3 becomes 2'],
  ['B', /^6\. Network/, 'Optimize > Network', 'rebuild', 'Run-once rows keep their own state'],
  ['B', /^7\. Fixes/, 'System > Checkup > Fixes', 'merge', 'Finding, fix, verify in one place'],

  ['C', /^1\. Pulse tab/, 'Gaming > Pulse', 'rebuild', 'Name kept: it is the product'],
  ['C', /^2\. Pulse Cockpit/, 'Pulse Cockpit window (restyled)', 'rebuild', 'Same data, new components'],
  ['C', /^3\. Pulse HUD/, 'Pulse HUD (restyled, measured on bright and dark frames)', 'rebuild', 'Nothing runs while a game runs stays true'],
  ['C', /^4a\. Competitive/, 'Gaming > Games > Competitive mode', 'rebuild', 'Plain name; argv launch unchanged'],
  ['C', /^4b\. Games Library/, 'Gaming > Games', 'rebuild', ''],
  ['C', /^4d\. Game settings/, 'Gaming > Games > game settings sheet', 'rebuild', 'Premium gate kept'],
  ['C', /^5\. Game automation/, 'Gaming > Automation (the only copy)', 'merge', 'Was in Pulse > Rules and Games > Automation'],
  ['C', /^6\. Apps tab/, 'Gaming > Automation > Apps during games', 'merge', 'Codename "Backstage" goes'],
  ['C', /^7\. FiveM tab/, 'Gaming > FiveM', 'rebuild', 'Codename "Uplink" goes; 5 segments become sections'],
  ['C', /^8\. FiveM HUD/, 'FiveM HUD (restyled, no backdrop blur, one timer)', 'rebuild', 'Costliest overlay today'],
  ['C', /^9\. Latency tab/, 'System > Latency', 'rebuild', 'Codename "Cadence" goes; shown to everyone (owner, 2026-12-08)'],
  ['C', /^10\. Replay tab/, 'Gaming > Pulse > Sessions', 'merge', 'A recording is a session'],
  ['C', /^11\. FPS HUD window/, 'FPS HUD (restyled)', 'rebuild', ''],
  ['C', /^12\. FPS HUD settings/, 'Overlay settings window (restyled; entry from Pulse)', 'rebuild', ''],
  ['C', /^13\. Arma Reforger/, 'Gaming > Games > game settings (gets an entry point)', 'rebuild', 'The window exists but nothing opens it today'],
  ['C', /^14\. Home games carousel/, 'Home > Your games', 'rebuild', ''],

  ['D', /^1\. Home/, 'Home (state of the PC, next move, last change and Undo)', 'rebuild', '3D rig cut'],
  ['D', /^2\. Clean > Cleanup/, 'Clean > Cleanup', 'rebuild', 'Hold duration unified with JylliHold, stricter value kept for destructive items'],
  ['D', /^3\. Clean > Debloat/, 'Clean > Debloat', 'rebuild', ''],
  ['D', /^4\. Clean > Startup/, 'Clean > Startup', 'rebuild', ''],
  ['D', /^5\. System > Diagnostics/, 'System > Checkup', 'merge', 'Diagnostics, Fixes and hardware in one'],
  ['D', /^6\. System > Processes/, 'System > Processes', 'rebuild', 'Shown to everyone (owner, 2026-12-08)'],
  ['D', /^7\. System > Devices/, 'System > Checkup > Hardware', 'merge', ''],
  ['D', /^8\. System > BIOS/, 'System > Firmware', 'rebuild', 'WRITES_VERIFIED locks, WRITE typed confirm, Premium gate unchanged'],
  ['D', /^9\. System > Scheduler/, 'Clean > Schedule', 'merge', 'Scheduled work sits with what it schedules'],
  ['D', /^10\. System > Restore/, 'System > Changes > Restore points', 'merge', 'Codename "Lifeline" goes'],
  ['D', /^11\. System > History/, 'System > Changes > History', 'merge', 'One place for undo'],
  ['D', /^12\. Settings page|^12\.\d/, 'Settings (theme becomes colour only; accentColor and uiMode cut)', 'rebuild', 'Schema migration in Phase 2'],
  ['D', /^13\. Windows installer/, 'Installer / uninstaller (WPF, tokens generated from themes.json)', 'rebuild', 'Preview only, never installed'],
]

function rows(part) {
  const out = []
  let h = ''
  for (const line of fs.readFileSync(path.join(DIR, 'inventory', PARTS[part] + '.md'), 'utf8').split('\n')) {
    const m = line.match(/^#{2,3} (.*)/)
    if (m) { h = m[1]; continue }
    const r = line.match(/^\| (INV-[0-9A-Za-z]+) \| ([^|]*)\|/)
    if (r) out.push({ part, id: r[1], item: r[2].trim().replace(/\s+/g, ' ').slice(0, 70), h })
  }
  return out
}

const out = ['# 01 Mapping: every inventory row, old to new', '', 'Generated by `node tools/redesign/map-check.js` from `inventory/*.md`; do not edit by hand (edit RULES in the script). Ids are unique per part only, so a row is `A:INV-100`. Phase 4 ticks each row when its new home ships and the old code is deleted.', '']
const counts = {}
let missing = 0, total = 0
for (const part of Object.keys(PARTS)) {
  out.push(`## Part ${part} (${PARTS[part]})`, '', '| Row | Item | New home | Action |', '|---|---|---|---|')
  for (const r of rows(part)) {
    total++
    const rule = RULES.find(x => x[0] === part && x[1].test(r.h))
    if (!rule) { missing++; console.error('no destination:', part + ':' + r.id, '|', r.h); continue }
    counts[rule[3]] = (counts[rule[3]] || 0) + 1
    out.push(`| ${part}:${r.id} | ${r.item.replace(/\|/g, '/')} | ${rule[2]} | ${rule[3]} |`)
  }
  out.push('')
}
out.splice(3, 0, `**${total - missing} of ${total} rows mapped.** By action: ${Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(', ')}.`, '')
fs.writeFileSync(path.join(DIR, '01-mapping.md'), out.join('\n'))
console.log(`${total - missing}/${total} mapped`, counts)
process.exit(missing ? 1 : 0)
