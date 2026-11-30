'use strict'
// Optimoi > Korjaukset (ryhmä fixes2). Perheet: why_ st_ confirm_<korjauksen id>. `_1` = yksikkö.
LANG.fi.fixes2 = {
  eyeLoad: 'Tarkistetaan konetta', vLoad: 'Etsitään sopivia korjauksia', eyeReady: 'Kertaluontoiset korjaukset', vRec: '{n} korjausta ehdolla tälle koneelle', vRec_1: '1 korjaus ehdolla tälle koneelle', vNone: 'Valitse ongelma, joka sinulla on',
  lead: 'Jokainen korjaus ajetaan kerran ja kertoo, miten se päättyi. Aja korjaus vain ongelmaan, joka sinulla oikeasti on.', factTotal: '{n} korjausta', factRan: '{n} ajettu aiemmin',
  recT: 'Ehdolla tälle koneelle', recS: 'Perustuu laitteistoosi, peleihisi ja asetuksiisi. Ehdotus ei tarkoita, että jokin olisi rikki.',
  why_usb: 'Olet poistanut USB-virransäästön', why_valorant: 'Valorant on asennettu', why_nvidia: 'Koneessa on NVIDIA-näytönohjain', why_wifi: 'Kone käyttää Wi-Fiä',
  tagReboot: 'Vaatii uudelleenkäynnistyksen', tagRp: 'Luo ensin palautuspisteen', run: 'Aja', runA: 'Aja: {name}', running: 'Ajetaan', again: 'Aja uudelleen',
  ran: 'Ajettu viimeksi {ago}: {how}', ranOld: 'Ajettu aiemmin: {how}', st_ok: 'valmis', st_partial: 'valmis virhein', st_failed: 'epäonnistui',
  ago_now: 'juuri äsken', ago_m: '{n} min sitten', ago_h: '{n} h sitten', ago_d: '{n} päivää sitten', ago_d_1: 'eilen',
  confirmT: 'Ajetaanko {name}?',
  'confirm_fix-wifi': 'Tämä käynnistää Wi-Fi-palvelut, palauttaa osan sovittimen asetuksista ajurin oletuksiin ja nollaa verkkopinon. Yhteys katkeaa hetkeksi ja Windows täytyy käynnistää uudelleen.',
  'confirm_fix-winsock': 'Tämä palauttaa Windowsin verkkoasetukset oletuksiin. VPN-yhteydet ja jotkin verkkotyökalut voi joutua määrittämään uudelleen. Windows täytyy käynnistää uudelleen.',
  'confirm_fix-phantom-hid': 'Tämä poistaa syöte- ja USB-laitteet, jotka Windows luettelee mutta ei löydä. Vain irrotettu laite lisätään uudelleen, kun kytket sen.',
  'confirm_fix-print-spooler': 'Tämä poistaa kaikki tulostusta odottavat asiakirjat ja käynnistää tulostuspalvelun uudelleen.',
  lghubT: 'Logitech G HUB on asennettu', lghubS: 'USB-laitekorjaukset voivat vaikuttaa G HUBiin. Jos se lakkaa toimimasta, aja "Palauta Logitech G HUB".', lghubGo: 'Aja silti',
  ok: 'Valmis', okS: 'Jokainen vaihe ilmoitti onnistuneensa. Tarkista, poistuiko ongelma.', okReboot: 'Viimeistele käynnistämällä Windows uudelleen.',
  partial: 'Valmis virhein', partialS: 'Osa vaiheista ei onnistunut:', failed: 'Korjausta ei ajettu', unknownErr: 'Windows ei kertonut syytä. Tiedot löytyvät toimintolokista.',
  rpT: 'Mitään ei muutettu', rpS: 'Tämä korjaus vaatii ensin palautuspisteen, eikä sitä voitu luoda.', openRestore: 'Avaa palautuspisteet', openLog: 'Näytä toimintoloki',
  restartNow: 'Käynnistä nyt uudelleen', restartT: 'Käynnistetäänkö Windows nyt uudelleen?', restartB: 'Windows käynnistyy uudelleen 5 sekunnin kuluttua. Tallenna työsi ensin.', restartFail: 'Uudelleenkäynnistys epäonnistui. Käynnistä Windows uudelleen Käynnistä-valikosta.', restarting: 'Windows käynnistyy uudelleen',
}
Object.assign(LANG.fi.fixDescs, {
  'fix-valorant-cfg': 'Ottaa käyttöön Control Flow Guardin ja poikkeusketjun tarkistuksen, joita Valorantin huijauksenesto odottaa.',
  'fix-valorant-hvci': 'Ottaa käyttöön muistin eheyden (HVCI), jota jotkin Valorant-kokoonpanot vaativat.',
  'fix-nvidia-cp': 'Avaa NVIDIA-ohjauspaneelin suoraan, kun sitä ei löydy Käynnistä-valikosta.',
  'fix-wifi': 'Asettaa Wi-Fi-palvelut käynnistymään automaattisesti, ottaa sovittimen käyttöön, palauttaa sen virta- ja siirtoasetukset ja nollaa verkkopinon.',
  'fix-usb-ghosting': 'Palauttaa USB-virransäästön Windowsin oletukseen, kun hiiri pätkii, ääni piippaa tai USB-laitteet katkeilevat.',
  'fix-phantom-hid': 'Poistaa poistettujen ohjelmien jättämät syöte- ja USB-laitteet, jotka voivat aiheuttaa piippausta ja syöteviivettä käynnistyksessä.',
  'fix-ms-store': 'Rekisteröi Microsoft Storen uudelleen ja palauttaa Windows Updaten ja siihen liittyvät palvelut automaattisiksi.',
  'fix-audio': 'Käynnistää Windowsin äänipalvelut uudelleen ja rekisteröi äänikirjastot, kun ääntä ei kuulu tai se rätisee.',
  'fix-windows-defender': 'Kytkee Microsoft Defenderin ja reaaliaikaisen suojauksen takaisin päälle ja aloittaa pikatarkistuksen.',
})
