'use strict'
// The only table of drivers the Latency tab knows by name: what a file is, which kind it is, and which tab (if any) holds the
// settings and facts that relate to it. Text lives in LANG latency2 (`dn_<id>` name, `dw_<id>` what it is, `dh_<id>` what helps).
// A file that is not listed keeps its own file name and gets neutral text; nothing is guessed from a name. UMD, pure.
;(function (root) {
  // [id, kind, tab, file names (lower case, exact) or a RegExp]
  const TABLE = [
    ['nvidia', 'gpu', 'gpu', ['nvlddmkm.sys']],
    ['amdgpu', 'gpu', 'gpu', ['amdkmdag.sys', 'atikmdag.sys', 'amdkmdap.sys', 'atikmpag.sys']],
    ['intelgpu', 'gpu', 'gpu', /^igdkmd[a-z0-9]*\.sys$/],
    ['dxgkrnl', 'graphics', 'gpu', ['dxgkrnl.sys']],
    ['dxgmms', 'graphics', 'gpu', ['dxgmms1.sys', 'dxgmms2.sys']],
    ['win32k', 'graphics', null, ['win32k.sys', 'win32kbase.sys', 'win32kfull.sys']],
    ['ndis', 'network', 'network', ['ndis.sys']],
    ['tcpip', 'network', 'network', ['tcpip.sys', 'netio.sys', 'afd.sys', 'fwpkclnt.sys']],
    ['ndu', 'network', 'network', ['ndu.sys']],
    ['realteknet', 'network', 'network', /^rt(640|68|cx|u2|l8)[a-z0-9]*\.sys$/],
    ['intelnet', 'network', 'network', /^(e1[cdiqr]|e2f|ixgb|i40e|igc|ixs|ixt)[a-z0-9]*\.sys$/],
    ['killernet', 'network', 'network', /^(e2[2-5x]|kfeco|bfe2?x?)[a-z0-9]*\.sys$/],
    ['broadcomnet', 'network', 'network', /^(b57nd|bxvbd|l2nd)[a-z0-9]*\.sys$/],
    ['aquantianet', 'network', 'network', /^(aqnic|atlantic)[a-z0-9]*\.sys$/],
    ['intelwifi', 'wifi', 'network', /^(netw[a-z0-9]{2,}|netwtw[a-z0-9]*)\.sys$/],
    ['realtekwifi', 'wifi', 'network', /^(rtwlan|rtw[0-9a-z])[a-z0-9_]*\.sys$/],
    ['qualcommwifi', 'wifi', 'network', /^(qcwlan|athw|qca)[a-z0-9]*\.sys$/],
    ['mediatekwifi', 'wifi', 'network', /^(mtkwl|mtkwecx|netr28)[a-z0-9]*\.sys$/],
    ['vpn', 'network', 'network', /^(wintun|tap0901|tapnordvpn|wireguard)\.sys$/],
    ['storport', 'storage', 'diagnostics', ['storport.sys', 'classpnp.sys', 'disk.sys']],
    ['nvme', 'storage', 'diagnostics', ['stornvme.sys', 'secnvme.sys']],
    ['sata', 'storage', 'diagnostics', ['storahci.sys', 'ataport.sys', 'msahci.sys']],
    ['intelrst', 'storage', 'diagnostics', /^iastor[a-z0-9]*\.sys$/],
    ['amdstorage', 'storage', 'diagnostics', ['amdsata.sys', 'rcbottom.sys', 'rcraid.sys']],
    ['filesystem', 'storage', 'diagnostics', ['ntfs.sys', 'fltmgr.sys', 'refs.sys', 'wof.sys', 'fileinfo.sys', 'fastfat.sys', 'exfat.sys', 'unionfs.sys']],
    ['acpi', 'power', 'power', ['acpi.sys', 'acpiex.sys']],
    ['processor', 'power', 'power', ['intelppm.sys', 'amdppm.sys', 'processr.sys']],
    ['hdaudio', 'audio', 'devices', ['hdaudbus.sys', 'hdaudio.sys', 'portcls.sys', 'ks.sys']],
    ['realtekaudio', 'audio', 'devices', /^(rtkvhd|rtkvac)[a-z0-9]*\.sys$/],
    ['nvidiaaudio', 'audio', 'devices', /^nvhda[a-z0-9]*\.sys$/],
    ['usbaudio', 'audio', 'devices', ['usbaudio.sys', 'usbaudio2.sys']],
    ['usb', 'usb', 'devices', ['usbxhci.sys', 'usbhub3.sys', 'usbport.sys', 'usbehci.sys', 'ucx01000.sys', 'usbccgp.sys']],
    ['hid', 'input', 'devices', ['hidclass.sys', 'hidusb.sys', 'mouclass.sys', 'mouhid.sys', 'kbdclass.sys', 'kbdhid.sys', 'i8042prt.sys']],
    ['bluetooth', 'bluetooth', 'devices', /^(bth[a-z0-9]*|ibtusb)\.sys$/],
    ['kernel', 'system', null, ['ntoskrnl.exe', 'ntkrnlmp.exe', 'ntkrnlpa.exe']],
    ['hal', 'system', null, ['hal.dll']],
    ['wdf', 'system', 'devices', ['wdf01000.sys']],
    ['crypto', 'system', null, ['symcryptk.dll', 'cng.sys', 'ksecdd.sys']],
    ['hypervisor', 'virtualization', null, ['hvservice.sys', 'winhv.sys', 'winhvr.sys', 'vmbus.sys', 'vmbkmcl.sys']],
    ['vswitch', 'virtualization', 'network', ['vmswitch.sys', 'vfpext.sys', 'vwifimp.sys']],
    ['defender', 'security', null, ['wdfilter.sys', 'wdnisdrv.sys', 'mssecflt.sys']],
    ['anticheat', 'security', null, /^(easyanticheat[a-z0-9_]*|bedaisy|vgk|faceit)\.sys$/],
    ['monitortool', 'tool', null, /^(rtcore64|winring0x64|inpoutx64|cpuz[0-9a-z_]*|hwinfo[0-9a-z_]*)\.sys$/],
  ]

  const KIND_ICON = { gpu: 'display', graphics: 'layer-group', network: 'ethernet', wifi: 'wifi', storage: 'hard-drive', power: 'bolt', audio: 'volume-high', usb: 'plug', input: 'computer-mouse', bluetooth: 'tower-broadcast', system: 'gears', virtualization: 'cubes', security: 'shield-halved', tool: 'gauge', other: 'puzzle-piece' }
  const TAB_PAGE = { gpu: 'hardware', power: 'hardware', network: 'network', devices: 'devices', diagnostics: 'preflight' }

  const exact = new Map()
  for (const [id, kind, tab, match] of TABLE) if (Array.isArray(match)) for (const f of match) exact.set(f, { id, kind, tab })

  /** File name -> { id, file, kind, icon, tab, page, known }. '' (an address no module covers) -> the 'unresolved' entry. */
  function lookup(file) {
    const name = String(file == null ? '' : file).split(/[\\/]/).pop()
    const low = name.toLowerCase()
    let hit = exact.get(low) || null
    if (!hit && low) { const row = TABLE.find(r => r[3] instanceof RegExp && r[3].test(low)); if (row) hit = { id: row[0], kind: row[1], tab: row[2] } }
    const id = hit ? hit.id : name ? 'unknown' : 'unresolved'
    const kind = hit ? hit.kind : 'other'
    const tab = hit ? hit.tab : null
    return { id, file: name, kind, icon: KIND_ICON[kind], tab, page: tab ? TAB_PAGE[tab] : null, known: !!hit }
  }

  const ids = () => [...TABLE.map(r => r[0]), 'unknown', 'unresolved']
  const kinds = () => Object.keys(KIND_ICON)

  const api = { TABLE, TAB_PAGE, lookup, ids, kinds }
  root.JylliLatencyDrivers = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof window !== 'undefined' ? window : globalThis)
