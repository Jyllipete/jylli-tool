'use strict'
// How much temp cleanup would free. Counted here, not in PowerShell, with the same rules that do the cleaning, and within a time
// limit: a temp folder with a hundred thousand files must not hold up the whole scan. A cut-short count is marked partial.
const cleanup = require('../cleanup')

const BUDGET_MS = 3500

async function folderSizes({ env = process.env, budgetMs = BUDGET_MS, fs, now } = {}) {
  const ctl = { aborted: false }
  const timer = setTimeout(() => { ctl.aborted = true }, budgetMs)
  try {
    const [temp, wu] = await Promise.all(['clean-temp', 'clean-wu'].map(id => cleanup.walk.scanTarget(cleanup.targets.get(id), env, { ctl, fs, now })))
    return { tempBytes: temp.bytes, wuBytes: wu.bytes, sizesPartial: ctl.aborted }
  } finally { clearTimeout(timer) }
}

module.exports = { folderSizes, BUDGET_MS }
