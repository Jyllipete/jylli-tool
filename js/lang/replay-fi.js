'use strict'
// Pelaaminen > Toisto: istuntotoiminnot, kaavion selite ja vertailu (ryhmä replay2). Vanhemmat tekstit ovat fi.js:ssä.
LANG.fi.replay2 = {
  unknownGame: 'Tuntematon peli', hours: '{n} t', minutes: '{n} min',
  openFolder: 'Avaa kansio', folderFail: 'Tallennekansiota ei voitu avata', openGames: 'Avaa Pelit',
  export: 'Vie', exported: 'Tallenne tallennettu', exportFail: 'Tallennetta ei voitu tallentaa',
  delete: 'Poista', deleteT: 'Poistetaanko tämä tallenne?', deleteB: '{game}, {when}. Tätä ei voi kumota.', deleted: 'Tallenne poistettu', deleteFail: 'Tallennetta ei voitu poistaa',
  legend: 'Kaavion viivat', leftAxis: 'vasen akseli',
  cmpTitle: 'Verrattuna edelliseen istuntoon pelissä {game}', cmpWhen: 'Tallennettu {when}', cmpNone: 'Tallenna tämä peli vielä kerran, niin istuntoja voi verrata.',
  cmpUp: '+{diff} FPS (+{pct} %), oli {before}', cmpDown: '−{diff} FPS (−{pct} %), oli {before}', cmpSame: 'Suunnilleen sama, oli {before} FPS',
  cmpCaveat: 'Myös kartat, palvelimet ja asetukset muuttavat ruutunopeutta, joten yksi istuntopari on vihje, ei todiste.',
  delayLabel: 'Tietokoneen viive ilman hiirtä ja näyttöä', delayBadge: 'Tietokoneen viive {ms} ms',
  delayUp: '+{diff} ms (+{pct} %), oli {before} ms', delayDown: '−{diff} ms (−{pct} %), oli {before} ms', delaySame: 'Suunnilleen sama, oli {before} ms',
  slowT: '{name} on hidastunut', slow_low1: 'Hitaimmat ruudut (1 % lows) {before} → {after} FPS (−{pct} %)', slow_avg: 'Keskiarvo {before} → {after} FPS (−{pct} %)', slow_display: 'Tietokoneen viive {before} → {after} ms (+{pct} %)',
  slowSince: '{b} pelikertaa ennen ja {a} päivästä {date} alkaen.', slowOne: 'Vain yksi asia muuttui: {what}.', slowMany: 'Useampi asia muuttui, joten syytä ei tiedetä: {what}.', slowUnknown: 'Muutosta ei pystytty lukemaan.', slowAdvise: 'Jylli ei muuta mitään itsestään.',
  k_driver: 'näytönohjaimen ajuri', k_build: 'Windowsin koontiversio', k_gameVersion: 'pelin versio', k_res: 'näytön tarkkuus', k_hz: 'virkistystaajuus', k_tweaks: 'käytössä olevat säädöt',
}
Object.assign(LANG.fi.replay2, { cmpChanged: 'Välissä muuttui: {what}.', cmpUnchanged: 'Ajuri, Windows, pelin versio, näyttö ja säädöt olivat samat.' })
Object.assign(LANG.fi.replay2, {"chAdded": "otettiin käyttöön: {list}", "chRemoved": "kumottiin: {list}", "k_changes": "Jyllissä muutetut asetukset", "fastT": "{name} nopeutui", "fast_low1": "Hitaimmat ruudut (1 % alin) {before} → {after} FPS (+{pct} %)", "fast_avg": "Keskiarvo {before} → {after} FPS (+{pct} %)", "fast_display": "Koneen viive {before} → {after} ms (−{pct} %)", "fastNote": "Nämä ovat eri pelikertoja, eivät hallittu koe."})
