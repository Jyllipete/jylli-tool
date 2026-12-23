'use strict'
// Where a setting lives in each board maker's BIOS. BIOS names are never translated. A menu path is listed only when the maker's own page
// or manual says it (source id below); otherwise the step names the setting and no path. No BIOS search keys: not confirmed by any maker.
const SOURCES = {
  'asus-profile': 'https://www.asus.com/us/support/faq/1042256/',
  'msi-profile': 'https://www.msi.com/blog/how-to-speed-up-your-ram-with-overclocking-the-ultimate-guide-to-enabling-xmp-and-expo',
  'gigabyte-profile': 'https://download.gigabyte.com/FileList/Manual/mb_manual_amd800-bios_e_20260512.pdf',
  'asrock-profile': 'https://download.asrock.com/Manual/Software/AMD%20X870/Software_BIOS%20Setup%20Guide_English.pdf',
  'asus-rebar': 'https://edgeup.asus.com/?p=20113',
  'gigabyte-rebar': 'https://www.gigabyte.com/WebPage/785/NVIDIA_resizable_bar.html',
}

// key to open the full menu, where the maker says one is needed
const ADVANCED_KEY = { asus: 'F7', msi: 'F7' }
const SAVE_KEY = { asus: 'F10', msi: 'F10' }

// set: what to choose. cpu-specific values are picked by the caller's `vendor`.
const STEPS = {
  'memory-profile': {
    names: ['XMP', 'EXPO', 'D.O.C.P.'],
    path: {
      asus: { menu: 'Ai Tweaker > Ai Overclock Tuner', set: { amd: 'EXPO I', intel: 'XMP I' }, source: 'asus-profile' },
      msi: { menu: 'OC', set: { amd: 'EXPO', intel: 'XMP' }, source: 'msi-profile' },
      gigabyte: { menu: 'Tweaker > XMP/EXPO Profile', source: 'gigabyte-profile' },
      asrock: { menu: 'OC Tweaker > DRAM Profile Setting', source: 'asrock-profile' },
    },
  },
  rebar: {
    names: ['Above 4G Decoding', 'Re-Size BAR Support', 'CSM Support'],
    path: {
      asus: { menu: 'Advanced > PCI Subsystem Settings', source: 'asus-rebar' },
      gigabyte: { menu: 'Settings, Boot > CSM Support', source: 'gigabyte-rebar' },
    },
  },
  boost: { names: ['Core Performance Boost', 'Precision Boost', 'Turbo Mode', 'Intel Turbo Boost Technology'] },
  smt: { names: ['SMT Mode', 'SMT Control', 'Hyper-Threading'] },
  cores: { names: ['Active Processor Cores', 'CCD Control', 'Downcore Control'] },
  cppc: { names: ['CPPC', 'CPPC Preferred Cores'] },
  'gpu-slot': { names: ['PCIe Link Speed', 'PCIEX16 Link Mode'] },
  virt: { names: ['SVM Mode', 'Intel Virtualization Technology'] },
  secureboot: { names: ['Secure Boot'] },
  tpm: { names: ['fTPM', 'PTT', 'TPM Device'] },
  bootmode: { names: ['CSM', 'Boot Mode'] },
  posttime: { names: ['Memory Context Restore'] },
  'gpu-mode': { names: ['Graphics Mode', 'Switchable Graphics'] },
  aspm: { names: ['ASPM'] },
  cstates: { names: ['Global C-state Control', 'C-States'] },
  'fan-always-on': { names: ['Fan Always On'] },
  biosage: { names: [] },
  raptor: { names: [] },
}

/** @returns {{ names, menu|null, set|null, source|null, advancedKey|null }} for one row on this board maker */
function stepFor(rowId, { brand, cpuVendor } = {}) {
  const s = STEPS[rowId]
  if (!s) return null
  const p = (s.path && brand && s.path[brand]) || null
  return {
    names: s.names,
    menu: p ? p.menu : null,
    set: p && p.set ? p.set[cpuVendor] || null : null,
    source: p ? SOURCES[p.source] : null,
  }
}

const keys = brand => ({ advanced: ADVANCED_KEY[brand] || null, save: SAVE_KEY[brand] || null })

module.exports = { stepFor, keys, STEPS, SOURCES }
