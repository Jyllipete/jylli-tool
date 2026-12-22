'use strict'
// Kilpailutila (js/compete/page.js, Pelit-välilehden yläosa). Ryhmä `compete`.
LANG.fi.compete = {
  title: 'Kilpailutila', pick: 'Valitse peli, jota haluat tehostaa…', search: 'Hae pelejäsi', none: 'Pelejä ei löytynyt. Valitse pelin .exe Selaa-painikkeella.', browse: 'Selaa…',
  start: 'Käynnistä kilpailutila', stop: 'Pysäytä ja palauta', starting: 'Käynnistetään…', rescan: 'Hae pelit uudelleen', showOpts: 'Näytä asetukset', hideOpts: 'Piilota asetukset',
  shortcut: 'Luo pikakuvake', shortcutDone: 'Pikakuvake lisättiin työpöydälle. Windows pyytää lupaa sen käytössä, koska säätäminen vaatii järjestelmänvalvojan oikeudet.', shortcutFail: 'Pikakuvaketta ei voitu luoda.',
  found: 'Löytyi {n} peliä. Valitse yksi aloittaaksesi.', foundOne: 'Löytyi 1 peli. Valitse se aloittaaksesi.', noneFound: 'Asennettuja pelejä ei löytynyt vielä.',
  waiting: 'Odotetaan, että {name} käynnistyy… Mitään ei muuteta ennen kuin se on käynnissä.', running: '{name} on käynnissä · {n} muutosta voimassa · kaikki palautuu, kun suljet pelin.', runningNone: '{name} on käynnissä · muutoksia ei tarvittu.', ending: 'Palautetaan kaikki…',
  endedGame: 'Valmis. {applied} muutosta tehtiin ja {reverted} palautettiin.', endedStop: 'Pysäytetty. {reverted} muutosta palautettiin.', endedNone: '{name} ei käynnistynyt kolmen minuutin kuluessa. Mitään ei muutettu.', history: 'Avaa historia',
  note: 'Jotkin huijauksenesto-ohjelmat voivat estää prioriteetin ja ytimien muutokset. Ne vaiheet ohitetaan ja näkyvät alla.',
  e_busy: 'Istunto on jo käynnissä.', e_unknown: 'Peliä ei enää löydy listastasi. Hae pelit uudelleen ja valitse se uudestaan.', e_cannot: 'Jylli ei voi käynnistää tätä peliä itse. Käynnistä se omasta käynnistimestään tai valitse .exe Selaa-painikkeella.', e_launch: 'Peliä ei voitu käynnistää.',
  g_process: 'Pelin prosessi', g_background: 'Taustatoiminta', g_system: 'Järjestelmä',
  o_priority: 'Pelin prioriteetti', o_eco: 'Pidä peli poissa tehonsäästötilasta', o_cores: 'Suorittimen ytimet', o_shield: 'Sulje taustasovellukset (Game Shield)', o_services: 'Keskeytä Windows Search', o_tray: 'Pienennä Jylli pelin käynnistyessä', o_power: 'Korkean suorituskyvyn virtasuunnitelma', o_standby: 'Tyhjennä valmiustilamuisti alussa',
  h_priority: 'Nostaa pelin suoritinprioriteettia vain tämän istunnon ajaksi. Normaalia korkeampi on turvallinen lähes kaikille. Korkea voi nälvästää muita ohjelmia. Reaaliaikaista ei koskaan käytetä.',
  h_eco: 'Kertoo Windowsille, ettei peliä kuristeta virran säästämiseksi (EcoQoS). Vaikutus luetaan takaisin todisteeksi.',
  h_cores: 'Rajaa pelin tiettyihin suorittimen ytimiin tämän istunnon ajaksi. Vain suorittimellesi sopivat vaihtoehdot näytetään. Rajaus päättyy pelin mukana.',
  h_shield: 'Sulkee käynnistimet ja sovellukset, joita et tarvitse pelatessa, ja käynnistää ne uudelleen jälkeenpäin. Käyttää Game Shieldin poikkeuksia.',
  h_services: 'Pysäyttää Windows Searchin indeksoijan istunnon ajaksi ja käynnistää sen jälkeenpäin. Sitä ei koskaan poisteta käytöstä.',
  h_tray: 'Pienentää tämän ikkunan pois tieltä. Jylli jää käyntiin, jotta se voi perua kaiken.',
  h_power: 'Vaihtaa Tasapainotetun virtasuunnitelman Korkeaan suorituskykyyn istunnon ajaksi. Ohitetaan kannettavilla ja kaksois-CCD X3D -suorittimilla, joilla se voi haitata.',
  h_standby: 'Vapauttaa Windowsin pitämän välimuistin kerran heti pelin käynnistyttyä. Oletuksena pois.',
  p_normal: 'Normaali (ei muutosta)', p_above: 'Normaalia korkeampi', p_high: 'Korkea',
  c_all: 'Kaikki ytimet', c_pcores: 'Vain tehoytimet', c_vcache: 'Vain V-Cache-ytimet', c_skip0: 'Ohita ydin 0', c_custom: 'Oma valinta…',
  cu_all: 'Kaikki', cu_none: 'Ei mitään', cu_smtOn: 'SMT päällä', cu_smtOff: 'SMT pois', cu_cpu: 'CPU {n}', cu_thread: 'Ytimen toinen säie', cu_hint: 'Valitse vähintään 4 CPU:ta.',
  premium: 'Premium', locked: 'Premium-asetus. Valitse nähdäksesi mitä se tuo.',
  s_ok: 'Tehty', s_skip: 'Ohitettu', s_lock: 'Premium',
  r_laptop: 'Kannettava: jätetty ennalleen', r_x3d: 'Kaksois-CCD X3D: Windows hoitaa tämän', r_unknown: 'Nykyinen suunnitelma tuntematon', 'r_already-high': 'Korkea suorituskyky on jo käytössä', 'r_not-balanced': 'Ei Tasapainotettu, joten jätetty ennalleen', 'r_no-high': 'Tällä koneella ei ole Korkea suorituskyky -suunnitelmaa',
  'r_already-set': 'Pelillä on jo korotettu prioriteetti', 'r_not-on-this-pc': 'Ei käytettävissä tällä suorittimella', 'r_custom-too-few': 'Valitse vähintään 4 CPU:ta', 'r_custom-invalid': 'Valittua CPU:ta ei ole', 'r_custom-all': 'Kaikki CPU:t valittu: ei mitään rajattavaa',
  r_denied: 'Windows tai huijauksenesto esti sen', 'r_not-changed': 'Windows ei muuttanut sitä', 'r_not-switched': 'Windows ei vaihtanut sitä', 'r_not-purged': 'Mitään ei vapautunut', 'r_not-pinned': 'Ytimiä ei voitu rajata', 'r_not-started': 'Game Shield ei käynnistynyt', 'r_none-running': 'Jo pysäytetty', r_error: 'Epäonnistui', 'r_not-applied': 'Ei tehty', 'r_bad-exe': 'Ei kelvollinen ohjelman nimi', r_unproven: 'Ei voitu vahvistaa',
}

// Singular forms (used when the count is 1).
Object.assign(LANG.fi.compete, {
  running_1: "{name} on käynnissä · 1 muutos voimassa · kaikki palautuu, kun suljet pelin.",
})
