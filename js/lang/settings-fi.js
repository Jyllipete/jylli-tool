'use strict'
// Asetukset-välilehti (js/settings). Avainperheet kuten settings-en.js.
LANG.fi.settings2 = {
  searchPh: 'Hae asetuksista', searchCount: '{n} osumaa', searchCount_1: '1 osuma', searchNone: 'Mikään ei vastaa hakua ”{q}”', searchNoneSub: 'Kokeile lyhyempää sanaa tai ominaisuuden nimeä.', searchClear: 'Tyhjennä haku',
  statusLabel: 'Tila yhdellä silmäyksellä', navLabel: 'Asetusten osiot', sheetLabel: 'Tarkista muutokset',

  sec_general: 'Yleiset', sec_appearance: 'Ulkoasu', sec_sound: 'Äänet ja opastus', sec_gaming: 'Pelatessa', sec_sensors: 'Anturit', sec_discord: 'Discord-tila', sec_account: 'Tili', sec_privacy: 'Tietosuoja ja tiedot', sec_about: 'Päivitykset ja tiedot',
  sub_general: 'Kieli ja käynnistys.',
  sub_appearance: 'Miltä sovellus näyttää.',
  sub_sound: 'Käyttöliittymän äänet ja opastetut kierrokset.',
  sub_gaming: 'Mitä Jylli Tool tekee, kun pelaat.',
  sub_sensors: 'Mitä tältä koneelta voidaan lukea, ja miksi jotain puuttuu. Tyhjät kohdat ovat normaaleja: kaikki koneet eivät kerro kaikkea.',
  sub_discord: 'Mitä profiilissasi näkyy, täsmälleen niin kuin Discord sen saa.',
  sub_account: 'Discord-tili, jolla sovellus on kirjautunut.',
  sub_privacy: 'Mitä jaetaan, mitä tallennetaan tänne ja miten saat sen mukaasi.',
  sub_about: 'Versio, päivitykset ja tiedot tukea varten.',

  theme: 'Teema', themeColour: 'Teeman väri', themeHint: 'Koko sovelluksen korostusväri. Vie osoitin teeman päälle kokeillaksesi sitä.',
  glassBackdrop: 'Tausta', glassBackdropHint: 'Mitä lasin takana näkyy. Taustakuvasi luetaan vain tällä tietokoneella, sumennetaan, eikä sitä lähetetä mihinkään.',
  backdrop_grove: 'Lehto', backdrop_dawn: 'Aamu', backdrop_tide: 'Vuorovesi', backdrop_wallpaper: 'Oma taustakuva',
  themeDesc_jylli: 'Tunnusomainen violetti', themeDesc_fern: 'Syvä, rauhallinen vihreä', themeDesc_mauve: 'Pehmeä luumu', themeDesc_ultramarine: 'Kirkas, vahva sininen', themeDesc_fog: 'Vaalea, viileä harmaa', themeDesc_apricot: 'Lämmin oranssi', themeDesc_moss: 'Hillitty oliivinvihreä', themeDesc_dusk: 'Syvä siniharmaa', themeDesc_glass: 'Uusi asettelu: kelluva lasi, telakka ja sulava liike',
  d_language: 'Sovelluksen ja Discord-tilasi kieli.',
  d_silentMode: 'Pelisession ajan Windowsin ilmoitukset ovat pois, Discord-tilasi piilossa ja Jylli Tool saa korkeamman prioriteetin. Vaatii, että pelien seuranta on päällä.',

  on: 'Päällä', off: 'Pois', premium: 'Premium', free: 'Ilmainen', getPremium: 'Hanki Premium', welcomeFilm: 'Toista tervetulofilmi', saved: 'Tallennettu', saveFailed: 'Ei tallennettu. Aiempi arvo säilyi.',
  retry: 'Yritä uudelleen', refresh: 'Päivitä', repair: 'Korjaa', unknown: 'Tuntematon', cancel: 'Peruuta', close: 'Sulje', undo: 'Kumoa', undone: 'Aiemmat arvot palautettu', copied: 'Kopioitu', copyFail: 'Kopiointi ei onnistunut',

  changedMark: 'Muutettu oletuksesta', changedCount: '{n} muutettu oletuksesta', changedCount_1: '1 muutettu oletuksesta',
  resetRow: 'Palauta oletus', resetSection: 'Palauta osio', resetT: 'Palauta asetukset', resetAll: 'Palauta kaikki…', resetNone: 'Kaikki on jo oletusarvoissa.', resetCount: '{n} asetusta eroaa uudesta asennuksesta. Kieli ja käyttöön otetut säädöt säilyvät.', resetCount_1: '1 asetus eroaa uudesta asennuksesta. Kieli ja käyttöön otetut säädöt säilyvät.',
  resetSheetT: 'Palauta: {name}', resetSheetS: '{n} asetusta palautuu oletukseen', resetSheetS_1: '1 asetus palautuu oletukseen', resetGo: 'Palauta {n} asetusta', resetGo_1: 'Palauta 1 asetus', allSettings: 'kaikki asetukset', resetDone: '{n} asetusta palautettu', resetDone_1: '1 asetus palautettu', partialFail: '{n} ei voitu muuttaa', partialFail_1: '1 ei voitu muuttaa',

  startupDev: 'Vain asennettu sovellus voi lisätä itsensä Windowsin käynnistykseen.',
  startupBroken: 'Päällä, mutta Windowsissa ei ole Jylli Toolin käynnistystehtävää.',
  lowResNote: 'Vaikuttaa, kun Jylli Tool on ilmaisinalueella.',
  tAccount: 'Tili', tStartup: 'Käynnistys Windowsin mukana', tVersion: 'Versio',
  up_error_download: 'Lataus epäonnistui', up_error_install: 'Ei asentunut', up_idle: 'Ei vielä tarkistettu', up_checking: 'Tarkistetaan…', up_current: 'Ajan tasalla', up_available: '{v} saatavilla', up_downloading: 'Ladataan {p} %', up_ready: 'Käynnistä uudelleen', up_error: 'Tarkistus epäonnistui', up_unsupported: 'Kehitysversio',
  su_on: 'Päällä', su_off: 'Pois', su_broken: 'Vaatii korjauksen', su_dev: 'Ei tässä versiossa',
  sensorsCoverage: 'lukemaa saatavilla tällä koneella', sensorsCoverageAria: '{n}/{total} anturilukemaa saatavilla', sensorsN: '{n}/{total} luettavissa', grpDisk: 'Levy', grpNet: 'Verkko',
  presenceFail: 'Discord-tilaa ei voitu lukea.',
  acctFail: 'Tiliä ei voitu lukea.', acctUnnamed: 'Discord-tili', acctPremiumS: 'Premium-ominaisuudet ovat käytössä.', acctFreeS: 'Ilmaiset ominaisuudet ovat käytössä.', acctNoneS: 'Kirjaudu saadaksesi ominaisuutesi käyttöön.', copyId: 'Kopioi Discord ID',

  backupT: 'Varmuuskopioi ja palauta', backupS: 'Tallenna asetuksesi tiedostoon tai lataa ne tälle tai toiselle koneelle. Tilin tiedot ja käyttöön otetut säädöt eivät koskaan ole mukana.', backupExport: 'Vie', backupImport: 'Tuo…',
  exportOk: '{n} asetusta tallennettu', exportOk_1: '1 asetus tallennettu', exportFail: 'Tiedostoa ei voitu tallentaa',
  importFailT: 'Tiedostoa ei tuotu', importErr_unreadable: 'Tiedostoa ei voitu lukea.', importErr_too_large: 'Tiedosto on liian suuri ollakseen asetusten varmuuskopio.', importErr_parse: 'Tiedosto ei ole kelvollista JSON-muotoa.', importErr_format: 'Tämä ei ole Jylli Toolin asetusten varmuuskopio.', importErr_version: 'Varmuuskopio on tehty eri versiolla, eikä sitä voi lukea.',
  importT: 'Tuo asetukset', importS: 'Tiedostosta {file}', importSame: '{n} vastaa jo', importNone: 'Kaikki tiedoston asetukset vastaavat jo nykyisiä.', importGo: 'Ota {n} muutosta käyttöön', importGo_1: 'Ota 1 muutos käyttöön', importDone: '{n} asetusta tuotu', importDone_1: '1 asetus tuotu',
  rejectedT: 'Ei tuoda', rej_unknown: 'ei ole asetus', rej_invalid: 'arvoa ei tunnisteta', rej_not_imported: 'valitaan erikseen jokaisella koneella', rej_premium: 'vaatii Premiumin', machineNote: 'muuttaa tämän koneen Windowsia',

  dataT: 'Jylli Toolin tiedot tällä koneella', dataS: 'Kaikki, mitä sovellus säilyttää omassa kansiossaan.', dataFail: 'Tietokansiota ei voitu lukea.', dataPartial: 'Kansio on hyvin suuri, joten vain osa laskettiin.', dataOpen: 'Avaa kansio', openFail: 'Kansiota ei voitu avata',
  b_settings: 'Asetukset', b_history: 'Muutoshistoria', b_backups: 'Kumoamisen varmuuskopiot', b_sessions: 'Pelisessiot', b_logs: 'Lokit', b_state: 'Välilehtien tiedot', b_cache: 'Sovelluksen välimuisti',

  upT_waiting: 'Odotetaan, että lopetat pelaamisen', upT_error_download: 'Lataus keskeytyi', upT_error_install: 'Käytössä on yhä {from}', upT_idle: 'Tarkista uusi versio', upT_checking: 'Tarkistetaan päivityksiä', upT_current: 'Sinulla on uusin versio', upT_available: 'Versio {v} on saatavilla', upT_downloading: 'Ladataan päivitystä', upT_ready: 'Päivitys valmis asennettavaksi', upT_error: 'Päivitysten tarkistus ei valmistunut', upT_unsupported: 'Päivitykset eivät ole käytössä tässä versiossa',
  upS_waiting: 'Mitään ei käynnistetä uudelleen pelin aikana. Päivitys asentuu, kun suljet Jylli Toolin.', upS_error_damaged: 'Tiedosto ei vastannut tarkistussummaa, joten se hylättiin.', upS_error_disk: 'Levyllä ei ole tarpeeksi vapaata tilaa.', upS_error_install: 'Päivitys ei asentunut. Yritä uudelleen tai hae asennusohjelma lataussivulta.', upS_idle: 'Jylli Tool tarkistaa myös pian käynnistymisen jälkeen.', upS_checking: 'Kysytään julkaisupalvelimelta…', upS_current: 'Ei asennettavaa.', upS_available: 'Lataa nyt ja asenna, kun sinulle sopii.', upS_downloading: 'Voit jatkaa sovelluksen käyttöä.', upS_ready: 'Käynnistä uudelleen nyt, tai asennus tehdään kun suljet sovelluksen.', upS_error_offline: 'Julkaisupalvelimeen ei saatu yhteyttä. Tarkista internetyhteys.', upS_error_missing: 'Julkaisupalvelimella ei ole juuri nyt päivitystietoja. Yritä myöhemmin uudelleen.', upS_error_other: 'Tarkistuksessa meni jotain vikaan. Tarkemmat tiedot ovat lokissa.', upS_unsupported: 'Tämä on kehitysversio. Asennettu sovellus päivittää itsensä.',
  upPage: 'Lataussivu', upAmount: '{p} % · {a} / {b} MB', autoDl: 'Lataa päivitykset automaattisesti', d_autoDl: 'Uudet versiot latautuvat taustalla, eivät koskaan pelin aikana. Sinä päätät, milloin käynnistetään uudelleen.', upCheck: 'Tarkista päivitykset', upDownload: 'Lataa', upRestart: 'Käynnistä ja päivitä', upNotes: 'Uutta', installed: 'Asennettu', lastChecked: 'Tarkistettu {t}', neverChecked: 'Ei vielä tarkistettu',
  age_now: 'juuri äsken', age_min: '{n} min sitten', age_h: '{n} t sitten', age_d: '{n} päivää sitten', age_d_1: '1 päivä sitten',

  healthT: 'Käyttöön otetut säädöt', healthS: 'Tarkista, että käyttöön ottamasi säädöt ovat yhä voimassa. Windows-päivitykset voivat palauttaa niitä.', healthRun: 'Tarkista nyt', healthFail: 'Tarkistusta ei voitu suorittaa.', healthNone: 'Ei vielä tarkistettavia säätöjä.', healthUnread: '{n} säätöä ei voitu lukea.', healthUnread_1: '1 säätöä ei voitu lukea.',
  healthOk: 'Kaikki {n} tarkistettua säätöä ovat voimassa', healthOk_1: 'Tarkistettu säätö on voimassa', healthOff: '{n} säätöä ei ole enää voimassa', healthOff_1: '1 säätö ei ole enää voimassa', healthUnknown: '{n} ei voitu lukea', healthUnknown_1: '1 ei voitu lukea',

  buildT: 'Tämä versio', buildS: 'Hyödyllinen, kun pyydät apua. Kopio jättää käyttäjänimesi pois poluista.', copyDetails: 'Kopioi tiedot', relaunchAdmin: 'Käynnistä järjestelmänvalvojana', infoFail: 'Version tietoja ei voitu lukea.', f_os: 'Järjestelmä', f_run: 'Käynnissä', f_install: 'Asennuskansio', f_data: 'Sovelluksen tiedot', runAdmin: 'Järjestelmänvalvojana', runUser: 'Tavallisena käyttäjänä',
  communityT: 'Yhteisö ja tuki', communityS: 'Kysy ja ilmoita ongelmista Jyllin Discordissa.',

  fingerprint: '{n} käyttöön otettua säätöä ei ehkä sovi nykyiselle laitteistolle.', fingerprint_1: '1 käyttöön otettu säätö ei ehkä sovi nykyiselle laitteistolle.',
  cmdSub: 'Asetukset · {section}',
}
