'use strict'
// Siivouksen Siivoa-näkymä (js/cleanup/*), lisätään fi.js:n `cleanup2`-ryhmään. Hakijoittain: fn_ nimi, w_ miksi sen voi poistaa, h_ mitä tapahtuu.
Object.assign(LANG.fi.cleanup2, {
  segReclaim: 'Siivoa',
  eyeDrive: '{used} / {total} käytössä', hScan: 'Luetaan asemaa', lScan: 'Jokainen kansio käydään läpi samoilla säännöillä, joilla siivous toimii.', lScanFiles: '{files} tiedostoa luettu, tähän mennessä {size}',
  hReady: '{size} voi poistaa', lStays: 'Kaikki pysyy poissa.', lSplit: '{stays} pysyy poissa. {refills} täyttyy uudelleen, kun käytät ohjelmia.', lNone: '{size} voidaan siivota. Valitse, mitä haluat.',
  hRun: '{size} poistettu tähän mennessä', lRun: 'Jokainen rivi näyttää, mitä oikeasti tapahtui. Avoimiin ja omiin tiedostoihisi ei kosketa.',
  hMoved: '{size} siirretty sivuun', hNothingDone: 'Mitään ei poistettu', lDoneHeld: 'Lisäksi {held} säilytetään 14 päivää, joten voit perua sen.', lMoved: 'Tiedostot säilytetään 14 päivää, joten voit perua siirron. Tila vapautuu sen jälkeen tai kun painat Vapauta nyt.',
  heldNote: '{size} säilytetään 14 päivää, jotta voit perua. Se tila vapautuu myöhemmin tai kun painat Vapauta nyt.',
  legendStays: 'Pysyy poissa', legendRefills: 'Täyttyy uudelleen', legendOff: 'Ei valittu',
  barUsed: 'Kaikki muu', barCan: 'Voidaan siivota', barFree: 'Vapaana', segRest: '{n} pienempää', stripAria: 'Siivottavat kohteet suurimmasta alkaen. Valitse tai poista valinta painamalla palaa.',
  lane_safe: 'Valmiina poistettavaksi', laneSub_safe: 'Välimuisteja, väliaikaisia tiedostoja ja jälkeen jääneitä kopioita. Niissä ei ole mitään omaasi.',
  lane_review: 'Sinä päätät', laneSub_review: 'Poistaminen maksaa jotain, tai vain sinä tiedät, haluatko sen.',
  lane_permanent: 'Ei voi perua', laneSub_permanent: 'Eivät kuulu koskaan Siivoa-painikkeeseen. Pidä rivin painike pohjassa.',
  tagStays: 'Pysyy poissa', tagBack: 'Takaisin noin {days} päivässä', tagRefills: 'Täyttyy uudelleen', tagHeld: '14 päivää aikaa perua', tagUnreadable: '{n} kansiota ei voitu lukea',
  flag_saves: 'Sisältää tallennuksia tai töitäsi', flag_settings: 'Sisältää asetuksia',

  fn_appcaches: '{name}: välimuisti', fn_temp: 'Vanhat Temp-kansiot ({n})', fn_drivers: 'Vanha {name}-ajuri {version}', 'fn_installers_driver-download': '{name}: ladattu ajuri', fn_installers_unpacked: '{name}: asennustiedostot', fn_installers_updater: '{name}: päivitysasennin',
  fn_versions: '{name}: vanhat versiot', fn_leftovers: '{name}: jäänteet', short_driver: 'Ajuri {version}',
  gn_appcaches: 'Muiden sovellusten välimuistit', gn_updaters: 'Sovellusten säilyttämät asentimet', gs_more: '{names} ja {n} muuta',
  gw_appcaches: 'Tunnistettu sisällön perusteella. Kirjautumiset, asetukset ja sivustojen tallentamat tiedot eivät kuulu näihin.', gw_updaters: 'Viimeisimmän päivityksen asennin. Ohjelma on jo päivitetty.',
  w_appcaches: 'Selaintyyppinen välimuisti. Ohjelma rakentaa sen uudelleen.', w_temp: 'Näihin kansioihin ei ole koskettu vähintään viikkoon.',
  w_drivers: '{className}-ajuri {version}. Mikään laite ei käytä sitä; laitteesi käyttävät versiota {newer}.', 'w_installers_driver-download': 'Versio {version} on jo asennettu. Tämä on lataus, josta se asennettiin.',
  w_installers_unpacked: 'Asentimen purkamat ja jälkeen jättämät tiedostot.', w_installers_updater: 'Päivitys on jo asennettu.', w_versions: 'Päivitykset jättivät ne jälkeensä. Uusin versio jää.', w_leftovers: 'Ohjelmaa ei ole enää asennettu. Sen kansiot ovat yhä tallella.',
  h_delete: 'Poistetaan. Ohjelma tekee uuden, kun tarvitsee.', h_hold: 'Siirretään sivuun ja säilytetään 14 päivää. Yksi painike palauttaa.', h_driver: 'Kopioidaan talteen, minkä jälkeen Windows itse poistaa sen. Windows kieltäytyy, jos ajuri on käytössä. Kysyy kerran järjestelmänvalvojan lupaa.',

  pPick: 'Valitse rivi, niin näet, mitä siinä on ja mitä sille tapahtuu.', pWhy: 'Miksi sen voi poistaa', pAfter: 'Mitä tapahtuu', pBack: 'Tuleeko se takaisin?', pWhere: 'Sijainti', pBiggest: 'Suurimmat tiedostot', pMore: 'ja {n} muuta kansiota',
  pBackNo: 'Ei. Se pysyy poissa.', pBackUse: 'Kyllä, kun käytät ohjelmaa.', pBackDays: 'Kyllä. Suunnilleen saman verran {days} päivässä.', pBackSlow: 'Hitaasti: näin suureksi kasvaminen kesti noin {days} päivää.',
  pOpen: 'Näytä Resurssienhallinnassa', pNever: 'Älä koskaan koske tähän kansioon', neverDone: 'Tähän kansioon ei kosketa enää', neverTitle: 'Ei kosketa koskaan: {n} kansiota', neverRemove: 'Salli taas',

  holdTitle: 'Palautettavissa', holdSub: '{size} odottaa. Se vie tilaa, kunnes se vapautetaan.', holdDays: 'Siirretty {date}, {n} päivää jäljellä', restore: 'Palauta', freeNow: 'Vapauta nyt', freeAll: 'Vapauta kaikki nyt',
  purgeTitle: 'Vapauta tila nyt', purgeBody: '{size} poistetaan pysyvästi. Sitä ei voi enää palauttaa.', purged: '{size} vapautettu', restored: 'Palautettu paikalleen', restoreFail: 'Toiminto ei onnistunut. Tiedostot ovat yhä tallessa.',
  hk_temp: 'Vanhat Temp-kansiot', hk_versions: 'Vanhat ohjelmaversiot', hk_leftovers: 'Poistettujen ohjelmien jäänteet', hk_driver: 'Vanhat ajurit', hk_drivers: 'Vanha ajuri', hk_installers: 'Asennustiedostot', hk_appcaches: 'Sovelluksen välimuisti', hk_files: 'Tiedostot',

  confirmReview: 'Osa valituista maksaa jotain, esimerkiksi hitaamman ensimmäisen käynnistyksen.', confirmDriver: 'Vanhojen ajurien poistaminen kysyy Windowsilta järjestelmänvalvojan lupaa.',
  rHeld: 'Palautettavissa', rDisk: 'Vapaa tila', rKept: '{size} säilytetty', rFreeNow: 'Vapauta {size} nyt', rNote: 'Vapautetut määrät on mitattu siitä, mitä oikeasti poistettiin.',
  'e_restart-pending': 'Odottaa Windowsin uudelleenkäynnistystä', 'e_admin-declined': 'Järjestelmänvalvojan lupaa ei annettu', 'e_copy-failed': 'Kopiota ei voitu tehdä, joten mitään ei poistettu', 'e_windows-refused': 'Windows kieltäytyi: sitä tarvitaan yhä',
})
