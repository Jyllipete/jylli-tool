'use strict'
// Classifies Run-key startup items. An item is only offered when it IS a known program: its executable or its Run name matches
// exactly. A folder name or part of a word is never enough. Protection is matched loosely on purpose: leaving something alone costs
// nothing, switching off fan control or an anti-cheat does.

const PROTECTED = [
  { cat: 'security', re: /defender|securityhealth|windows security|avast|\bavg\b|norton|bitdefender|kaspersky|mcafee|malwarebytes|\beset\b|sophos|webroot|f-secure|trend ?micro|avira|crowdstrike|sentinel|vanguard|vgtray|anti-?cheat|faceit/i },
  { cat: 'driver', re: /realtek|rtkaud|nvidia|nvcpl|radeon|rtss|igfx|synaptics|touchpad|bluetooth|waves ?maxx|dolby|nahimic|sonic ?studio|armoury|aura|msi ?(center|dragon|afterburner)|corsair|icue|logi(tech)?|lghub|razer|steelseries|hyperx|ngenuity|wacom|elgato|openrgb|fan ?control|hwinfo|ryzen ?master|rgb|nitrosense|predatorsense|pslauncher|hotkey|vantage|throttlestop/i },
  { cat: 'updater-security', re: /windows ?update|jusched|adobearm|adobe ?arm|googleupdate|edgeupdate|braveupdate/i },
  { cat: 'server', re: /media server|plexmediaserver|sunshine|parsec|syncthing/i },
]

// category -> executables and Run value names (lower case) that are that program.
const PROGRAMS = {
  launcher: { exes: ['steam', 'epicgameslauncher', 'origin', 'eadesktop', 'ealauncher', 'upc', 'ubisoftconnect', 'battle.net', 'galaxyclient', 'riotclientservices', 'playnite.desktopapp', 'playnite.fullscreenapp', 'xboxpcapp'],
    names: ['steam', 'epicgameslauncher', 'eadm', 'ea desktop', 'ubisoft connect', 'battle.net', 'gogalaxy', 'riotclient', 'rockstar games launcher'] },
  chat: { exes: ['discord', 'discordptb', 'ms-teams', 'teams', 'skype', 'slack', 'zoom', 'telegram', 'whatsapp', 'signal', 'viber', 'ciscocollabhost'],
    names: ['discord', 'teams', 'com.squirrel.teams.teams', 'skype', 'com.squirrel.slack.slack', 'zoom', 'telegram desktop', 'viber', 'ciscowebexstart'] },
  media: { exes: ['spotify', 'ituneshelper', 'applemusic', 'deezer', 'tidal', 'winamp', 'winampa'], names: ['spotify', 'ituneshelper', 'applemusic', 'deezer', 'tidal'] },
  cloud: { exes: ['onedrive', 'dropbox', 'googledrivefs', 'icloudservices', 'iclouddrive', 'megasync', 'box'], names: ['onedrive', 'onedrivesetup', 'dropbox', 'googledrivefs', 'icloudservices', 'megasync'] },
  'vendor-bloat': { exes: ['msedge', 'ccxprocess', 'acrotray', 'onenotem', 'phoneexperiencehost'], names: ['ccxprocess', 'acrobat assistant 8.0', 'send to onenote', 'yourphone', 'phone link'] },
}

// Store apps are listed by their package name, not an executable: the known identities, matched from the start.
const PACKAGES = [
  ['vendor-bloat', /^microsoft\.yourphone/],
  ['launcher', /^microsoft\.gamingapp/],
  ['chat', /^(msteams|microsoftteams|microsoft\.skypeapp|[\w]+\.whatsappdesktop|telegrammessengerllp\.)/],
  ['media', /^(spotifyab\.spotifymusic|appleinc\.(itunes|applemusic))/],
]

// Categories that may be disabled without asking. 'cloud' is reviewable but not default-on; the user opts in.
const SAFE = new Set(['launcher', 'chat', 'media', 'vendor-bloat'])
const OPT_IN = new Set(['cloud'])

/** The program a command line really starts: the file name without .exe, looking through "Update.exe --processStart X.exe" stubs. */
function exeOf(command) {
  const cmd = String(command || '')
  const stub = /--processStart(?:AndWait)?[= ]+"?([^"\s]+?)\.exe/i.exec(cmd)
  if (stub) return stub[1].toLowerCase()
  const m = /^\s*"([^"]+?)\.exe"/i.exec(cmd) || /^\s*(.+?)\.exe(?:\s|$)/i.exec(cmd)
  return m ? m[1].split(/[\\/]/).pop().toLowerCase() : ''
}

function categoryOf(name, command, company) {
  const exe = exeOf(command), key = String(name || '').trim().toLowerCase()
  // The company and the whole command only ever add protection.
  const hay = `${name || ''} ${command || ''} ${company || ''}`
  for (const r of PROTECTED) if (r.re.test(hay)) return r.cat
  if (key.startsWith('microsoftedgeautolaunch')) return 'vendor-bloat'
  for (const [cat, re] of PACKAGES) if (re.test(key)) return cat
  for (const [cat, p] of Object.entries(PROGRAMS)) if (p.exes.includes(exe) || p.names.includes(key)) return cat
  return 'unknown'
}

/** Normalises a probe item and adds category / safeToDisable / defaultOn. */
function classify(item) {
  const cat = categoryOf(item.name, item.cmd, item.company)
  return { ...item, category: cat, safeToDisable: SAFE.has(cat) || OPT_IN.has(cat), defaultOn: SAFE.has(cat) && !!item.enabled }
}

function summarize(items) {
  const list = (items || []).map(classify)
  return { items: list, enabledCount: list.filter(i => i.enabled).length, candidates: list.filter(i => i.enabled && i.safeToDisable) }
}

module.exports = { categoryOf, classify, summarize, SAFE, OPT_IN }
