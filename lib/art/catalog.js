'use strict'
// The ONLY list of pictures the app ships for games and programs (docs/ART_EVIDENCE.md has every source). Pure and UMD: main and the page
// load it. Game ids are those of lib/games/known.js, program ids those of lib/apps/known.js.
//   plate   tile colour behind a logo that does not read on its own (null = the neutral tile)
//   bleed   the icon is a full square picture: it fills the tile instead of sitting inside it
;(function (root) {
  const DIR = 'assets/art/'

  const g = (plate, bleed) => ({ plate: plate || null, bleed: !!bleed })
  const GAMES = {
    fivem: g(null, true), fortnite: g(null, true), gtav: g(), valorant: g(null, true), 'arma-reforger': g(null, true), minecraft: g(),
    cs2: g(null, true), apex: g(null, true), warzone: g(), rust: g(), 'the-finals': g(), r6siege: g(), overwatch2: g('#eef0f4'),
    tarkov: g(null, true), squad: g('#111214'), dayz: g(null, true), cyberpunk: g(), rdr2: g(), pubg: g(), rocketleague: g(),
  }

  const a = (file, plate) => ({ file, plate: plate || null })
  const APPS = {
    edge: a('edge.svg'), chrome: a('chrome.svg'), brave: a('brave.svg'), opera: a('opera.svg'), firefox: a('firefox.svg'),
    discord: a('discord.svg'), teams: a('teams.svg'), zoom: a('zoom.svg'), slack: a('slack.svg'), whatsapp: a('whatsapp.svg'),
    spotify: a('spotify.svg'), wallpaper: a('wallpaper.webp'), steam: a('steam.svg'), epic: a('epic.svg', '#2a2b30'), ea: a('ea.svg', '#111214'),
    ubisoft: a('ubisoft.svg', '#111214'), battlenet: a('battlenet.svg', '#0e6ebd'), gog: a('gog.svg', '#86328a'), riot: a('riot.svg', '#d32936'),
    xbox: a('xbox.svg'), playnite: a('playnite.svg'), obs: a('obs.svg'), medal: a('medal.webp', '#111214'), overwolf: a('overwolf.svg'),
    onedrive: a('onedrive.svg'), dropbox: a('dropbox.svg'), gdrive: a('gdrive.svg'), icue: a('icue.svg', '#111214'), synapse: a('synapse.svg', '#111214'),
    ghub: a('ghub.svg', '#0087bf'), armoury: a('armoury.svg', '#111214'), nvidia: a('nvidia.svg', '#111214'), vscode: a('vscode.svg'),
  }

  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k)
  /** { tall, wide, icon, plate, bleed } for a curated game id, or null. */
  function game(id) {
    if (!has(GAMES, id)) return null
    const base = DIR + 'games/' + id
    return { tall: base + '-tall.webp', wide: base + '-wide.webp', icon: base + '-icon.webp', ...GAMES[id] }
  }
  /** { icon, plate, bleed } for a program id, or null. */
  function app(id) { return has(APPS, id) ? { icon: DIR + 'apps/' + APPS[id].file, plate: APPS[id].plate, bleed: false } : null }

  const api = { DIR, GAMES, APPS, game, app }
  root.JylliArtCatalog = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof window !== 'undefined' ? window : globalThis)
