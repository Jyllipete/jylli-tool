'use strict'
// Järjestelmä > Historia (ryhmä hist2). Perheet: via_ src_ st_ fid_ did_ uf_ c_. `_1` = yksikkö.
LANG.fi.hist2 = {
  search: 'Hae muutoksia, avaimia tai nimiä', viaLabel: 'Tekijä', viaAll: 'Kaikki', chipsLabel: 'Suodata alueen mukaan', chipAll: 'Kaikki',
  via_manual: 'Sinun vaihtamasi', via_stage: 'Valmisteltu ja otettu käyttöön', 'via_auto-opti': 'Auto-Optimize', via_spw: 'Älykäs profiilivelho', via_ai: 'Tekoälyn suositus',
  'via_game-watcher': 'Peliprofiili', via_scheduler: 'Ajastin', 'via_safety-revert': 'Turvapalautus', via_undo: 'Kumoaminen',
  src_tweaks: 'Säädöt', src_startup: 'Käynnistys', src_apps: 'Sovellukset', src_debloat: 'Karsinta', src_games: 'Pelit', src_hardware: 'Laitteisto', src_fivem: 'FiveM', src_repairs: 'Korjaukset', src_auto: 'Auto-Optimize', src_look: 'Ulkoasu',

  eyeLoad: 'Luetaan lokia', vLoad: 'Haetaan jokaista muutosta', eyeFail: 'Ei luettu', vFail: 'Muutoslokia ei voitu lukea', vFailS: 'Mitään ei muutettu. Muutoksesi ovat yhä tallessa tällä koneella.', retry: 'Yritä uudelleen',
  eyeNone: 'Ei vielä muutoksia', vNone: 'Mitään ei ole vielä kirjattu', vNoneS: 'Tästä eteenpäin tekemäsi muutokset näkyvät tässä todellisine ennen- ja jälkeen-arvoineen, valmiina kumottaviksi.',
  eyeLast: 'Viimeisin muutos {ago}', vCount: '{n} muutosta kirjattu', vCount_1: '1 muutos kirjattu',
  lead: 'Jokainen Jylli Toolin tekemä muutos ennen- ja jälkeen-arvoineen. Kumoaminen kirjoittaa aiemmat arvot takaisin. Loki säilyy 90 päivää.',
  factToday: '{n} viimeisen vuorokauden aikana', factUndoable: '{n} kumottavissa', factUndone: '{n} kumottu',
  ago_now: 'juuri äsken', ago_m: '{n} min sitten', ago_h: '{n} h sitten', ago_d: '{n} päivää sitten', ago_d_1: 'eilen',

  exportCsv: 'Vie CSV', exportJson: 'Vie JSON', exportOk: 'Historia tallennettu', exportOkS: '{n} merkintää tiedostoon {file}', exportFail: 'Vienti epäonnistui', exportFailS: 'Tiedostoa ei voitu kirjoittaa. Kokeile toista kansiota.',

  did_apply: 'Otettu käyttöön', did_restore: 'Palautettu', did_undo: 'Kumoamismerkintä',
  st_undone: 'Kumottu', st_rolled: 'Palautuspiste peruutti', st_left: 'Jätetty asettamaksesi', st_restored: 'Palautus', st_marker: 'Kumoaminen',
  fid_exact: 'Tarkka kumoaminen', fid_part: '{n} kohtaa palaa Windowsin oletuksiin', fid_part_1: '1 kohta palaa Windowsin oletukseen', fid_partTip: 'Osaa muutoksesta ei voitu seurata tarkasti, joten kumoaminen käyttää niissä säädön omaa palautusta.',
  fid_none: 'Ei kumottavissa', fid_noneTip: 'Tästä muutoksesta ei tallennettu aiempaa arvoa, joten takaisin ei ole mitään kirjoitettavaa.',
  colItem: 'Asetus', colKey: 'Rekisteriavain', colBefore: 'Ennen', colAfter: 'Jälkeen', notSet: 'ei asetettu', notTracked: 'ei seurattu', savedCopy: 'alkuperäinen tallessa, palautuu kumottaessa',
  diffLabel: 'Muutoksen {name} arvot', diffMore: '{n} arvoa ei näytetä. Vie historia nähdäksesi kaikki.', diffNone: 'Arvoja ei tallennettu.', diffMarker: 'Tämä rivi kertoo, että aiempi muutos kumottiin.',

  undo: 'Kumoa', undoing: 'Kumotaan', reapply: 'Ota uudelleen', undoA: 'Kumoa {name}', reapplyA: 'Ota {name} uudelleen käyttöön',
  nChanges: '{n} muutosta', nChanges_1: '1 muutos', undoBatch: 'Kumoa nämä {n}', undoBatchA: 'Kumoa {n} yhdessä klo {time} tehtyä muutosta',
  sessionAt: 'Istunto alkoi {time}', undoSession: 'Kumoa kaikki {n} tältä istunnolta', showMore: 'Näytä {n} lisää ({left} jäljellä)',
  partialT: 'Kumotaanko Windowsin oletuksilla?', partialB: 'Kaikkia muutoksen {name} arvoja ei tallennettu. Ne kohdat palaavat Windowsin oletukseen, joka voi erota aiemmasta.',

  undoneN: '{n} muutosta kumottu', undoneN_1: 'Muutos kumottu', undoneS: 'Aiemmat arvot kirjoitettiin takaisin.', undoneFallback: 'Osa palautettiin Windowsin oletuksiin.',
  undoFailed: 'Kumoaminen epäonnistui', uf_noAnswer: 'Jylli Tool ei saanut vastausta. Mitään ei merkitty kumotuksi.', uf_nothing: 'Tässä ei ole enää mitään kumottavaa.',
  uf_at: 'Pysähtyi kohtaan: {what}. Arvoa ei voitu kirjoittaa takaisin.', uf_error: 'Windows ilmoitti: {what}', uf_other: 'Aiempia arvoja ei voitu kirjoittaa takaisin. {what}',
  uf_partial: '{n} sitä edeltänyttä muutosta kumottiin.', uf_partial_1: '1 sitä edeltänyt muutos kumottiin.',

  olderT: 'Vanhempi säätöloki', olderS: 'Yksinkertainen lista käyttöön ottamistasi ja palauttamistasi kytkimistä, säilytetty viitteeksi.', olderEmpty: 'Vanhempi loki on tyhjä.', olderFail: 'Vanhempaa lokia ei voitu lukea.',
  nEntries: '{n} riviä', nEntries_1: '1 rivi', olderPath: 'Tallennettu: {path}', diffBtn: 'Arvot', diffA: 'Säädön {name} rekisteriarvot',
  olderClear: 'Tyhjennä vanhempi loki', olderClearT: 'Tyhjennetäänkö vanhempi loki?', olderClearB: 'Vain tämä yksinkertainen lista tyhjennetään. Yllä olevaan muutoslokiin ja sen kumoamiseen ei kosketa.', olderCleared: 'Vanhempi loki tyhjennetty', olderClearFail: 'Lokia ei voitu tyhjentää',

  unknownChange: 'Nimetön muutos', c_shell: 'Hiiren oikean painikkeen valikon kohta', c_pulseMouse: 'Osoittimen tarkennus pois', c_power_plan: 'Käytössä oleva virrankäyttösuunnitelma', c_power_timeout: 'Näytön ja lepotilan aikakatkaisu', 'c_power_plan-tidy': 'Virrankäyttösuunnitelmat siivottu', c_power_wake: 'Herätysoikeudet', c_power_mode: 'Windowsin virtatila',
  c_look: 'Työpöydän ulkoasu', c_display: 'Näytön virkistystaajuus', c_gpuLimit: 'GPU:n tehoraja', c_gpuCard: 'Pelin näytönohjain', c_gpuDriver: 'NVIDIA-ajurin asetus', c_gpuHags: 'Laitteistokiihdytetty GPU-ajoitus', c_priority: 'Prosessin {name} CPU-prioriteetti', c_kbd: 'Näppäimistön toistonopeus',
  'c_diag_enable-trim': 'Korjaus: TRIM päälle', 'c_diag_enable-firewall': 'Korjaus: palomuuri päälle', 'c_diag_enable-wu': 'Korjaus: Windows Update päälle', 'c_diag_launcher-priority': 'Korjaus: käynnistimen prioriteetti', 'c_diag_restore-pagefile': 'Korjaus: Windows hallitsee sivutustiedostoa', c_diag_memdiag: 'Korjaus: muistitesti ajastettu', 'c_diag_dism-sfc': 'Korjaus: Windowsin järjestelmätiedostot', c_diag_restart: 'Uudelleenkäynnistys', c_diag_runtimes: 'Korjaus: ajonaikaiset kirjastot asennettu',
}

// Singular forms (used when the count is 1).
Object.assign(LANG.fi.hist2, {
  exportOkS_1: "1 merkintä tiedostoon {file}",
  diffMore_1: "1 arvo ei näy. Vie historia nähdäksesi sen.",
})
