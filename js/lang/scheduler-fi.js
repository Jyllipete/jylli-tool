'use strict'
// Ajastin-välilehti "Rhythm" (ryhmä sched2). Avainperheet kuten scheduler-en.js.
;(function () {
  if (typeof LANG === 'undefined') return
  LANG.fi.sched2 = {
    title: 'Ajastin', loading: 'Luetaan ajastettuja tehtäviä', failEyebrow: 'Ei luettu', failT: 'Ajastettuja tehtäviä ei voitu lukea', failS: 'Windows ei vastannut. Mitään ei muutettu.', retry: 'Yritä uudelleen', rescan: 'Päivitä',
    footNote: 'Windows ajaa nämä itse, myös kun Jylli Tool on kiinni. Jokainen ajo kirjoittaa lyhyen merkinnän, jonka tämä sivu lukee.',

    v_none: 'Mitään ei ole vielä ajastettu', v_healthy: '{n} rutiinia, kaikki kunnossa', v_healthy_1: '1 rutiini, kunnossa', v_attention: '{n} rutiinia vaatii huomiota', v_attention_1: '1 rutiini vaatii huomiota', v_paused: 'Kaikki rutiinit ovat tauolla',
    noneT: 'Anna ylläpidon hoitua itsestään', noneS: 'Valitse mitä ajetaan ja milloin. Aloita valmiista pohjasta tai rakenna oma.',
    runningBig: 'Käynnissä', dueNow: 'Vuorossa nyt', untilNext: '{name} · {day} {time}', atStartupBig: 'Käynnistyksessä', atLogonBig: 'Kirjautuessa', nothingBig: 'Ei tulossa', nothingS: 'Jatka rutiinia, niin näet seuraavan ajon.',
    stActive: 'Käytössä', stPaused: 'Tauolla', stFreed: 'Vapautettu 30 päivässä', stRuns: 'Onnistuneet ajot, 30 päivää',

    cd_s: '{s} s', cd_ms: '{m} min {s} s', cd_m: '{m} min', cd_hm: '{h} t {m} min', cd_dh: '{d} pv {h} t', took_under: 'alle sekunti',
    age_now: 'juuri nyt', age_min: '{n} min sitten', age_hour: '{n} t sitten', age_day: '{n} päivää sitten', age_day_1: '1 päivä sitten',

    dow0: 'su', dow1: 'ma', dow2: 'ti', dow3: 'ke', dow4: 'to', dow5: 'pe', dow6: 'la',
    dowL0: 'Sunnuntaisin', dowL1: 'Maanantaisin', dowL2: 'Tiistaisin', dowL3: 'Keskiviikkoisin', dowL4: 'Torstaisin', dowL5: 'Perjantaisin', dowL6: 'Lauantaisin', days_all: 'Joka päivä',

    wkTitle: 'Tuleva viikko', wkHint: 'Valitse ajo nähdäksesi sen rutiinin', wkEmpty: 'Tällä viikolla mitään ei ajeta kellonajan mukaan', wkToday: 'Tänään', wkTomorrow: 'Huomenna', wkNow: 'Nyt',
    wkMark: '{name}, {day} kello {time}', wkBand: '{name}, {n} ajoa sinä päivänä', wkBand_1: '{name}, 1 ajo sinä päivänä', wkStartup: 'Käynnistyksessä', wkLogon: 'Kirjautuessa',
    wkRestore: 'Palautuspiste', wkRestoreMark: 'Automaattinen palautuspiste, {day} kello {time}', wkRestoreEvery: '{n} päivän välein', wkRestoreEvery_1: 'joka päivä', wkRestoreNote: 'Asetetaan Palautus-välilehdellä. Toimii, kun Jylli Tool on auki.',

    w_startup: 'Jokaisessa käynnistyksessä', w_startupD: '{n} min käynnistyksen jälkeen', w_logon: 'Jokaisessa kirjautumisessa', w_logonD: '{n} min kirjautumisen jälkeen', w_hourly: '{n} tunnin välein', w_hourly_1: 'Joka tunti',
    w_daily: 'Joka päivä kello {time}', w_weekly: '{days} kello {time}', w_weekly2: 'Joka toinen viikko: {days} kello {time}', w_weekly4: 'Neljän viikon välein: {days} kello {time}', w_other: 'Muu aikataulu',
    c_catch: 'ajetaan myöhemmin, jos jää väliin', c_wake: 'herättää koneen', c_game: 'ohitetaan pelin aikana', c_ac: 'vain verkkovirralla',
    nw_startup: 'käynnistyksessä', nw_logon: 'kirjautuessa', nw_hourly: '{n} t välein', nw_hourly_1: 'tunneittain', nw_daily: 'päivittäin', nw_weekly: 'viikoittain', nameFmt: '{what}, {when}', nameMore: '{first} + {n} muuta', nameUnknown: 'Vanha tehtävä',

    's_clean-temp': 'Väliaikaistiedostot', 's_clean-errorlogs': 'Kaatumisvedokset ja virheraportit', 's_clean-deliveryopt': 'Päivitysten jakovälimuisti', 's_clean-nvidia': 'NVIDIA-varjostinvälimuisti', 's_clean-amd-shader': 'AMD-varjostinvälimuisti', 's_clean-downloads': 'Vanhat lataukset', 's_optimize-drive': 'Optimoi järjestelmäasema', 's_free-ram': 'Vapauta valmiustilamuisti', 's_flush-dns': 'Tyhjennä DNS-välimuisti',
    'sh_clean-temp': 'Temp-tiedostot', 'sh_clean-errorlogs': 'Kaatumisvedokset', 'sh_clean-deliveryopt': 'Päivitysvälimuisti', 'sh_clean-nvidia': 'NVIDIA-varjostimet', 'sh_clean-amd-shader': 'AMD-varjostimet', 'sh_clean-downloads': 'Vanhat lataukset', 'sh_optimize-drive': 'Aseman optimointi', 'sh_free-ram': 'Muistin vapautus', 'sh_flush-dns': 'DNS',
    'sd_clean-temp': 'Oma ja Windowsin temp-kansio. Viimeisen vuorokauden tiedostot säilyvät.', 'sd_clean-errorlogs': 'Muistivedokset ja jonossa olevat Windowsin virheraportit.', 'sd_clean-deliveryopt': 'Päivitystiedostot, joita Windows säilyttää muille koneille jaettaviksi.', 'sd_clean-nvidia': 'Pelit rakentavat sen uudelleen, aluksi voi nykiä.', 'sd_clean-amd-shader': 'Pelit rakentavat sen uudelleen, aluksi voi nykiä.', 'sd_clean-downloads': 'Latausten tiedostot, joihin ei ole koskettu 30 päivään. Poistetaan lopullisesti.', 'sd_optimize-drive': 'SSD:lle retrim, kiintolevylle eheytys.', 'sd_free-ram': 'Tyhjentää välimuistissa olevan muistin. Windows täyttää sen käytön mukaan uudelleen.', 'sd_flush-dns': 'Unohtaa tallennetut osoitteet, jotta ne haetaan uudelleen.',
    'pv_optimize-drive': 'Ajaa Windowsin oman optimoinnin asemalle {drive}. Windows valitsee retrimin (SSD) tai eheytyksen (kiintolevy).', 'pv_free-ram': 'Tyhjentää valmiustilan muistilistan. Tiedostoihin ei kosketa.', 'pv_flush-dns': 'Ajaa komennon ipconfig /flushdns. Tiedostoihin ei kosketa.',
    g_clean: 'Siivous', g_speed: 'Nopeus', g_network: 'Verkko', lane_safe: 'Turvallinen', lane_cost: 'Pieni haitta', lane_permanent: 'Pysyvä',
    why_nvidia: 'Vaatii NVIDIA-näytönohjaimen.', why_amd: 'Vaatii AMD-näytönohjaimen.', why_profile: 'Käyttäjäkansiota ei löytynyt.',

    listT: 'Rutiinit', listN: '{n} tällä koneella', newBtn: 'Uusi rutiini', emptyT: 'Ei vielä rutiineja', emptyS: 'Rutiini on yksi Windows-tehtävä, joka ajaa valitsemasi vaiheet aikataulun mukaan.',
    selectRow: 'Valitse {name}', selectAll: 'Valitse kaikki', selected: '{n} valittu', bulkLabel: 'Valitut rutiinit', pause: 'Tauota', resume: 'Jatka', del: 'Poista', clear: 'Tyhjennä',
    st_ready: 'Valmiina', st_running: 'Käynnissä', st_paused: 'Tauolla', st_failed: 'Epäonnistui', legacyTag: 'Vanha tehtävä', upgrade: 'Päivitä',
    runNow: 'Aja nyt', running: 'Käynnissä', edit: 'Muokkaa', editName: 'Muokkaa: {name}', more: 'Lisää', moreName: 'Lisää toimintoja: {name}', dup: 'Monista', hist: 'Historia', copyOf: '{name}, kopio', swPause: 'Tauota {name}', swResume: 'Jatka {name}',
    nx_paused: 'Tauolla', nx_startup: 'Seuraava käynnistys', nx_logon: 'Seuraava kirjautuminen', nx_none: 'Ei tulossa', noRecords: 'Ei ajomerkintöjä',
    barsAria: 'Viimeiset {n} ajoa: {ok} onnistui, {bad} epäonnistui, {skip} ohitettiin', barsAria_1: 'Viimeisin ajo: {ok} onnistui, {bad} epäonnistui, {skip} ohitettiin',
    last_running: 'Käynnissä nyt', last_never: 'Ei vielä ajettu', last_ok: 'Ajettu {ago} · {freed} vapautui', last_okPlain: 'Ajettu {ago}', last_game: 'Ohitettu {ago}: peli oli käynnissä', last_skipped: 'Ohitettu {ago}', last_failed: 'Epäonnistui {ago}', last_failedCode: 'Epäonnistui {ago} ({code})', last_refused: 'Ei käynnistynyt {ago}: ehdot eivät täyttyneet', last_stopped: 'Keskeytyi {ago} ennen valmistumista',

    awayT: 'Poissa ollessasi', awayRuns: '{n} ajoa', awayRuns_1: '1 ajo', awayFreed: '{freed} vapautui', awayFailed: '{n} epäonnistui', awayGame: '{n} ohitettiin pelin takia', awaySkipped: '{n} ohitettiin', awayAck: 'Merkitse nähdyksi',
    adminT: 'Muutokset vaativat järjestelmänvalvojan oikeudet', adminB: 'Voit katsella, mutta Windows hylkää muutokset näihin tehtäviin.', relaunch: 'Käynnistä järjestelmänvalvojana',

    fT_failing: '{name} epäonnistui viimeksi', fS_failing: 'Windows ilmoitti {code}. Historiasta näet, mikä vaihe epäonnistui.', fa_history: 'Näytä historia',
    fT_missed: '{name}: {n} ajoa jäi väliin', fT_missed_1: '{name}: yksi ajo jäi väliin', fS_missed: 'Kone oli sammuksissa tai lepotilassa. Rutiini voi herättää koneen ajaakseen ajallaan.', fa_wake: 'Herätä kone ajoon',
    fT_legacy: '{n} tehtävää vanhasta Ajastimesta', fT_legacy_1: '1 tehtävä vanhasta Ajastimesta', fS_legacy: 'Niissä ei ole ikärajoja, pelitarkistusta eikä ajohistoriaa. Päivitys säilyttää aikataulun ja lisää kaikki kolme.', fa_upgrade: 'Päivitä',
    fT_shaderOften: 'Varjostinvälimuisti tyhjennetään liian usein', fS_shaderOften: '{name} tyhjentää sen useammin kuin {days} päivän välein. Pelit rakentavat sen joka kerta uudelleen, mikä voi aiheuttaa nykimistä.', fa_weekly: 'Vaihda viikoittaiseksi',
    fT_ramOften: 'Muistia vapautetaan hyvin usein', fS_ramOften: '{name} ajetaan useammin kuin {hours} tunnin välein. Windows täyttää välimuistin kuitenkin uudelleen, joten tämä lähinnä hidastaa.', fa_daily: 'Vaihda päivittäiseksi',
    fT_duplicate: '{step} ajetaan {n} rutiinissa', fS_duplicate: 'Niillä on samanlainen aikataulu, joten yksi riittää yleensä.', fa_show: 'Näytä',
    fT_windowsDefrag: 'Windows optimoi asemat jo itse', fS_windowsDefrag: 'Windowsin oma ajastettu optimointi on päällä, joten {name} tekee saman työn uudelleen.', fa_pause: 'Tauota rutiini', dismiss: 'Piilota',

    cmpNew: 'Uusi rutiini', cmpEdit: 'Muokkaa rutiinia', cmpDup: 'Monista rutiini', cmpSub: 'Windows ajaa sen itse, myös kun Jylli Tool on kiinni.', starters: 'Aloita pohjasta',
    st_tuneup: 'Viikkohuolto', st_tuneup_d: 'Tyhjentää temp-tiedostot, kaatumisvedokset ja päivitysvälimuistin sekä DNS-välimuistin.', st_signin: 'Puhdas kirjautuminen', st_signin_d: 'Siisti temp-kansio ja tuore DNS pian kirjautumisen jälkeen.', 'st_shaders-nvidia': 'Varjostimien uusinta', 'st_shaders-nvidia_d': 'Tyhjentää NVIDIA-varjostinvälimuistin neljän viikon välein.', 'st_shaders-amd': 'Varjostimien uusinta', 'st_shaders-amd_d': 'Tyhjentää AMD-varjostinvälimuistin neljän viikon välein.', st_custom: 'Rakenna oma', st_custom_d: 'Valitse vaiheet, ajankohta ja ehdot.',
    whatH: 'Mitä ajetaan', whenH: 'Milloin', condH: 'Ehdot', k_startup: 'Käynnistys', k_logon: 'Kirjautuminen', k_hourly: 'Tunnit', k_daily: 'Päivittäin', k_weekly: 'Viikoittain',
    delayL: 'Odota ensin', delay0: 'Ei viivettä', minN: '{n} min', hoursL: 'Toistuu', hourN: '{n} t', timeL: 'Kellonaika', daysL: 'Päivät', everyL: 'Toisto', every1: 'Joka viikko', every2: '2 viikkoa', every4: '4 viikkoa',
    o_skipGame: 'Ohita pelin aikana', oh_skipGame: 'Tarkistetaan tehtävän alkaessa. Ajo merkitään ohitetuksi.', o_acOnly: 'Vain verkkovirralla', oh_acOnly: 'Kannettavassa ei käynnisty akulla.', o_catchUp: 'Aja myöhemmin, jos jää väliin', oh_catchUp: 'Ajetaan mahdollisimman pian ohitetun ajan jälkeen.', o_wake: 'Herätä kone ajoon', oh_wake: 'Herättää lepotilassa olevan koneen määrättyyn aikaan.',
    nameL: 'Nimi (valinnainen)', namePh: 'Esimerkiksi: sunnuntaisiivous',
    pvT: 'Mitä tapahtuu', pvPick: 'Valitse vähintään yksi vaihe, niin näet mitä rutiini tekee.', pvRuns: 'Seuraavat ajot', pvEvent: 'Ajetaan joka kerta, kun näin tapahtuu.', pvNoRuns: 'Valitse päivä ja aika, niin näet seuraavat ajot.', pvTouches: 'Mihin se koskee',
    pvAge: 'Vain yli {n} tuntia vanhat tiedostot', pvAgeDays: 'Vain tiedostot, joihin ei ole koskettu {n} päivään', pvAll: 'Kaikki näiden paikkojen tiedostot', pvKeep: 'asiakirjat ja kuvat säilyvät', pvMissing: 'ei vielä tällä koneella', pvMore: '{n} paikkaa lisää', pvGames: 'Ohitetaan, kun jokin {n} tunnetusta pelistä on käynnissä.', pvGames_1: 'Ohitetaan, kun tunnettu peli on käynnissä.',
    ackL: 'Ymmärrän, että Latauksista poistettuja tiedostoja ei voi palauttaa.', create: 'Luo rutiini', save: 'Tallenna muutokset', saving: 'Tallennetaan ja tarkistetaan', cancel: 'Peruuta', close: 'Sulje',

    histT: 'Ajohistoria', histEmpty: 'Ajoja ei ole vielä merkitty', histEmptyS: 'Merkintä ilmestyy tähän seuraavan ajon jälkeen.', histLegacy: 'Vanhan Ajastimen tehtävät eivät merkitse ajojaan. Päivitä tämä, niin näet ne.', hTotal: '{n} ajoa · {freed} vapautettu', hTotal_1: '1 ajo · {freed} vapautettu', hCode: 'Windowsin tuloskoodi: {code}',
    h_ok: 'Onnistui', h_failed: 'Epäonnistui', h_skipped: 'Ohitettu', hSkippedGame: 'Ohitettu: peli oli käynnissä',
    hStepOk: 'Valmis', hStepFail: 'Epäonnistui', hStepPurge: 'Windows ei antanut tyhjentää muistilistaa', hStepApp: 'Ohitettu: sovellus oli auki', hStepMem: '{mb} MB välimuistia vapautui', hStepFreed: '{freed} vapautui {n} tiedostosta', hStepFreed_1: '{freed} vapautui 1 tiedostosta', hStepNew: '{n} uudempaa tiedostoa säilyi', hStepNew_1: '1 uudempi tiedosto säilyi', hStepPersonal: '{n} asiakirjaa tai kuvaa säilyi', hStepPersonal_1: '1 asiakirja tai kuva säilyi', hStepInUse: '{n} käytössä', hStepInUse_1: '1 käytössä',

    delT: 'Poistetaanko {name}?', delTn: 'Poistetaanko {n} rutiinia?', delB: 'Windows lopettaa sen ajamisen. Aiempien ajojen merkinnät säilyvät.', delBn: 'Windows lopettaa niiden ajamisen. Aiempien ajojen merkinnät säilyvät.', delOk: 'Poista',
    tCreated: '{name} ajastettiin', tSaved: 'Muutokset tallennettu', tPaused: '{n} rutiinia tauotettu', tPaused_1: '{name} tauotettu', tResumed: '{n} rutiinia jatkuu', tResumed_1: '{name} jatkuu', tRemoved: '{n} rutiinia poistettu', tRemoved_1: '{name} poistettu', tUpgraded: 'Päivitetty. Vanha tehtävä poistettiin.',
    tStarted: '{name} käynnistettiin', tDone: '{name} valmistui: {freed} vapautui', tDonePlain: '{name} valmistui', tDoneFail: '{name} epäonnistui', tDoneGame: '{name} ohitettiin: peli on käynnissä', tDoneSkip: '{name} ohitettiin', tDoneNoRecord: '{name} ajettiin, mutta merkintää ei syntynyt', tTimeout: '{name} on yhä käynnissä. Tarkista myöhemmin.',

    r_no_steps: 'Valitse vähintään yksi vaihe.', r_no_days: 'Valitse vähintään yksi päivä.', r_bad_time: 'Anna kellonaika.', r_ack: 'Vahvista pysyvä poisto jatkaaksesi.', r_no_kind: 'Valitse, milloin se ajetaan.',
    r_premium_required: 'Ajastin on Premium-ominaisuus.', r_busy: 'Toista muutosta tallennetaan vielä.', r_invalid: 'Pyyntö ei ollut kelvollinen.', r_not_found: 'Tehtävää ei enää ole.', r_legacy: 'Päivitä tämä tehtävä ennen muokkaamista.', r_running: 'Se on juuri käynnissä. Yritä uudelleen, kun se on valmis.',
    r_not_admin: 'Windows hylkäsi: tarvitaan järjestelmänvalvojan oikeudet.', r_register_failed: 'Windows ei voinut tallentaa tehtävää.', r_not_confirmed: 'Windows ei vahvistanut muutosta. Lista näyttää todellisen tilan.', r_unsafe_folder: 'Merkintäkansio on linkki, joten mitään ei tallennettu.', r_too_long: 'Rutiini on liian suuri yhdeksi tehtäväksi. Poista vaihe.', r_start_failed: 'Windows ei voinut käynnistää tehtävää.', r_old_remains: 'Uusi rutiini tallennettiin, mutta vanhaa tehtävää ei voitu poistaa.', r_not_upgradable: 'Tätä tehtävää ei voi päivittää. Poista se ja tee uusi rutiini.', r_unread: 'Windows ei vastannut.', r_failed: 'Toiminto ei onnistunut.',
  }
})()

// Singular forms (used when the count is 1).
Object.assign(LANG.fi.sched2, {
  pvAge_1: "Vain yli 1 tunnin vanhat tiedostot",
  pvAgeDays_1: "Vain tiedostot, joihin ei ole koskettu 1 päivään",
  pvMore_1: "1 paikka lisää",
  delTn_1: "Poistetaanko 1 rutiini?",
})
