// npm run readme:check: broken links, missing pictures or alt text, facts that drifted from the code, EN and FI out of step.
const fs = require('fs'), path = require('path')
const facts = require('./facts')
const ROOT = path.join(__dirname, '..', '..')
const problems = []
const PAGES = [
  { file: 'README.md', lang: 'en', premium: 'Premium', sections: { pulse: 'Pulse', latency: 'Latency', fivem: 'FiveM', scheduler: 'Scheduler' } },
  { file: 'README.fi.md', lang: 'fi', premium: 'Premium', sections: { pulse: 'Pulse', latency: 'Viive', fivem: 'FiveM', scheduler: 'Ajastin' } },
]

const shapes = PAGES.map(page => {
  const text = fs.readFileSync(path.join(ROOT, page.file), 'utf8')
  const fail = m => problems.push(`${page.file}: ${m}`)
  const prose = text.replace(/```[\s\S]*?```/g, '')

  const targets = [...prose.matchAll(/(?:src|href|srcset)="([^"]+)"/g), ...prose.matchAll(/\]\(([^)\s]+)\)/g)].map(m => m[1])
  for (const t of targets) {
    if (/^(https?:|#|mailto:)/.test(t)) continue
    if (!fs.existsSync(path.join(ROOT, t.split('#')[0]))) fail('missing file ' + t)
  }
  for (const [img] of prose.matchAll(/<img\b[^>]*>/g)) if (!/\balt="[^"]+"/.test(img)) fail('image without alt text: ' + img.slice(0, 80))

  const rows = prose.split(/\r?\n/).filter(l => /^\| [^|]+ \| [^|]+ \| (Free\+?|Premium|Ilmainen\+?) \|/.test(l)).map(l => l.split('|').map(c => c.trim()))
  if (rows.length !== facts.pages) fail(`page table has ${rows.length} rows, the app has ${facts.pages} pages`)
  for (const id of facts.premiumPages) {
    const name = page.sections[id], row = rows.find(r => r[2] === name)
    if (!name) fail(`new Premium page "${id}": add its name to tools/readme/check.js`)
    else if (!row || row[3] !== page.premium) fail(`${name} must be marked ${page.premium}`)
  }
  if (rows.filter(r => r[3] === page.premium).length !== facts.premiumPages.length) fail('number of Premium pages does not match js/routes.js')
  if (!prose.includes(String(facts.pages))) fail('page count missing: ' + facts.pages)
  if (!new RegExp(`\\b${facts.presets} (game|peli)`).test(prose)) fail('game preset count should be ' + facts.presets)
  if (!new RegExp(`\\b${facts.themes} (themes|teemaa)`).test(prose)) fail('theme count should be ' + facts.themes)

  return {
    headings: (prose.match(/^#{1,3} /gm) || []).join(''),
    pictures: [...new Set(targets.filter(t => t.startsWith('.github/readme/')).map(t => t.replace(new RegExp(`-${page.lang}-`), '-')))].sort().join(' '),
    mermaid: (text.match(/```mermaid/g) || []).length,
  }
})

for (const key of Object.keys(shapes[0])) if (shapes[0][key] !== shapes[1][key]) problems.push(`README.md and README.fi.md differ in ${key}`)

if (problems.length) { console.error(problems.join('\n')); process.exit(1) }
console.log('readme ok')
