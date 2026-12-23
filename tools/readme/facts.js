// Facts the README states, read from the code so tools/readme/check.js can catch a page that fell behind.
const fs = require('fs'), path = require('path')
const ROOT = path.join(__dirname, '..', '..')
const Routes = require(path.join(ROOT, 'js', 'routes.js'))

const tabs = Routes.SECTIONS.flatMap(s => s.tabs.map(t => ({ section: s.id, ...t })))
const main = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8')
const block = main.slice(main.search(/const PULSE_PRESETS\s*=/))
const presets = (block.slice(0, block.search(/\r?\n}\s*\r?\n/)).match(/^ {2}[\w-]+:\s*\{/gm) || []).length

module.exports = {
  pages: tabs.length,
  premiumPages: tabs.filter(t => t.premium).map(t => t.id),
  presets,
  themes: require(path.join(ROOT, 'js', 'theme-data.js')).ids.length,
}
