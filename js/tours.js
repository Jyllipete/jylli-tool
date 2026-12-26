'use strict'
// Tour definitions for js/tour.js. key = tab id (js/routes.js) or 'prolock'. Raise v to show a tour again. Stops whose target is missing are skipped.
// Each stop targets a data-tour attribute named <tab>-<topic>. Where a builder has no attribute, the tour's `tag` maps that name to a
// stable existing selector and the engine sets the attribute when the element appears (tools/check-ui.js verifies both kinds).
// Copy is voiced as "we", calm, no exclamation marks. Every string has en and fi.
;(function (root) {
  const T = (name, en, fi, o) => ({ sel: `[data-tour="${name}"]`, en: { t: en[0], b: en[1] }, fi: { t: fi[0], b: fi[1] }, ...o })

  root.JylliTours = {
    'simple-dashboard': { v: 1, stops: [
      T('sm-main', ['Your check-up page', 'The sentence here tells you if anything needs you.'], ['Koneesi tarkistussivu', 'Tämä lause kertoo, tarvitaanko sinua.']),
      T('sm-main', ['It only looks', 'Check my PC reads your PC and changes nothing. Try it, or press Next.'], ['Se vain katsoo', 'Tarkista koneeni lukee koneen eikä muuta mitään. Kokeile tai paina Seuraava.']),
      T('sm-boost', ['More speed', 'This lists what would make your PC faster. Nothing changes until you say yes.'], ['Lisää nopeutta', 'Tämä listaa, mikä nopeuttaisi konettasi. Mitään ei muuteta ennen kuin hyväksyt.']),
      T('sm-safety', ['A way back first', 'Keep a safety copy before changes, so you can return to today.'], ['Ensin paluutie', 'Tee varmuuskopio ennen muutoksia, niin voit palata tähän päivään.']),
      T('sm-undo', ['Changed your mind?', 'Undo puts things back the way they were.'], ['Muutitko mielesi?', 'Kumoa palauttaa asiat ennalleen.']),
      { sel: '.md-switch', en: { t: 'Want every switch?', b: 'Advanced shows them all. You can always come back to Simple.' }, fi: { t: 'Haluatko kaikki säädöt?', b: 'Laaja näyttää ne kaikki. Voit aina palata Helppoon.' } },
    ] },
    'simple-sm-speed': { v: 1, stops: [
      T('sm-boost', ['Start here', 'One button for the whole PC. You see the list before anything changes.'], ['Aloita tästä', 'Yksi nappi koko koneelle. Näet listan ennen kuin mitään muuttuu.']),
      T('sm-areas', ['One part at a time', 'Each of these has its own recommended settings.'], ['Osa kerrallaan', 'Jokaisella näistä on omat suositellut asetukset.']),
    ] },
    'simple-game-opti': { v: 1, stops: [
      T('sm-games', ['Your games', 'These are the games found on this PC. Play starts one.'], ['Pelisi', 'Tältä koneelta löytyneet pelit. Pelaa käynnistää pelin.']),
      { sel: '.sm-grid [data-act="play"]', en: { t: 'Pick one', b: 'Press Play on the game you want, or press Next.' }, fi: { t: 'Valitse yksi', b: 'Paina haluamasi pelin Pelaa tai paina Seuraava.' } },
      T('sm-games', ['Better, if you like', 'Where you see Make it run better, it shows what changes before doing anything.'], ['Halutessasi paremmin', 'Kun näet Paranna toimintaa, se näyttää muutokset ennen kuin tekee mitään.']),
    ] },
    'simple-cleanup': { v: 1, stops: [
      T('sm-files', ['Space you can get back', 'Only leftovers go. Your own pictures, documents and games stay.'], ['Tilaa takaisin', 'Vain jäänteet poistuvat. Omat kuvat, tiedostot ja pelit säilyvät.']),
      T('sm-startup', ['A faster start', 'These open on their own. Switching one off does not delete it.'], ['Nopeampi käynnistys', 'Nämä avautuvat itsestään. Pois kytkeminen ei poista ohjelmaa.']),
    ] },
    'simple-fixes': { v: 1, stops: [
      T('sm-symptoms', ['Something not working?', 'Pick what you see. Try a card: nothing happens until you agree.'], ['Jokin ei toimi?', 'Valitse, mitä näet. Kokeile korttia: mitään ei tapahdu ennen kuin hyväksyt.'], { act: true }),
    ] },
    advanced: { v: 1, stops: [
      { sel: '#j-nav', en: { t: 'Where things are', b: 'Optimize, Gaming, Clean and System. Each has its own tabs.' }, fi: { t: 'Mistä mikäkin löytyy', b: 'Optimointi, Pelaaminen, Siivous ja Järjestelmä. Jokaisessa on omat välilehtensä.' } },
      { sel: '#j-nav', en: { t: 'Nothing is one-way', b: 'Changes are listed under System, History, where you can undo them.' }, fi: { t: 'Kaiken voi perua', b: 'Muutokset näkyvät kohdassa Järjestelmä, Historia, jossa ne voi kumota.' } },
      { sel: '.j-jump', en: { t: 'Find any switch', b: 'Search finds pages and switches by name. Ctrl K opens it too.' }, fi: { t: 'Löydä mikä tahansa säätö', b: 'Haku löytää sivut ja säädöt nimellä. Myös Ctrl K avaa sen.' } },
    ] },
    home: { v: 3, stops: [
      T('home-ring', ['The score moves for a reason', 'It follows changes on this PC. Press Health, Tuned or Protected to see what it is made of.'], ['Pisteillä on syynsä', 'Ne seuraavat koneen muutoksia. Paina Terveys, Viritys tai Suojaus nähdäksesi, mistä ne koostuvat.']),
      T('home-moves', ['See the list first', 'Catch up lists everything before it does anything. Untick what you want to leave.'], ['Lista ensin', 'Ajan tasalle näyttää kaiken ennen kuin tekee mitään. Poista rasti, minkä haluat jättää.']),
      T('home-rig', ['And back again', 'What Catch up changes is recorded, and System, History puts it back.'], ['Ja takaisin', 'Muutokset kirjataan, ja Järjestelmä, Historia palauttaa ne.']),
    ] },
    windows: { v: 4, stops: [
      T('windows-goals', ['Start from what you want', 'Open a goal to review the list. Nothing changes until you approve it.'], ['Aloita tavoitteesta', 'Avaa tavoite ja katso lista. Mikään ei muutu ennen kuin hyväksyt.']),
      T('windows-views', ['Every switch, and the way back', 'All switches holds them all. History undoes any change.'], ['Kaikki säätimet ja paluutie', 'Kaikki säätimet sisältää jokaisen. Historiasta voi kumota muutoksen.']),
    ] },
    cpumem: { v: 3, tag: { 'cpumem-die': '[data-tour="cm-die"]', 'cpumem-mem': '[data-tour="cm-mem"]', 'cpumem-finds': '[data-tour="cm-finds"]', 'cpumem-views': '[data-tour="cm-views"]' }, stops: [
      T('cpumem-die', ['Your cores, live', 'One tile per physical core: the load, the real clock and the last minute as a line. A greyed tile is a core Windows has parked. Numbers come from the Windows performance counters, once a second.'], ['Ytimesi livenä', 'Yksi laatta jokaista fyysistä ydintä kohti: kuorma, todellinen kello ja viimeinen minuutti viivana. Harmaa laatta on ydin, jonka Windows on pysäköinyt. Luvut tulevat Windowsin suorituskykylaskureista sekunnin välein.']),
      T('cpumem-mem', ['Where your memory is', 'In use, waiting to be written, cached and free. The cached part is reusable at once, so a full-looking bar is often fine.'], ['Missä muistisi on', 'Käytössä, kirjoitusta odottava, välimuistissa ja vapaa. Välimuistissa oleva osa on heti uudelleenkäytettävissä, joten täyden näköinen palkki on usein ihan kunnossa.']),
      T('cpumem-finds', ['What can hold it back', 'Each line says whether it is clear, holding back, your choice or not measured. Open one to see the evidence and the fix.'], ['Mikä voi jarruttaa', 'Jokainen rivi kertoo, onko kohta kunnossa, jarruttaako se, onko se oma valintasi vai jäikö se mittaamatta. Avaa rivi nähdäksesi perusteen ja korjauksen.']),
      T('cpumem-views', ['Switches, speed check, per game', 'Switches are read back from Windows after every change. The speed check measures this PC before and after. Per game sets cores and priority for one program. History undoes any change.'], ['Säätimet, nopeustesti, pelikohtaiset', 'Säätimet luetaan Windowsista takaisin jokaisen muutoksen jälkeen. Nopeustesti mittaa tämän koneen ennen ja jälkeen. Pelikohtaisissa asetetaan yhden ohjelman ytimet ja prioriteetti. Historia kumoaa minkä tahansa muutoksen.']),
    ] },
    gpu: { v: 3, tag: { 'gpu-live': '[data-tour="gp-live"]', 'gpu-finds': '[data-tour="gp-finds"]', 'gpu-views': '[data-tour="gp-views"]' }, stops: [
      T('gpu-live', ['Your card, live', 'Load, clock, power, temperature and memory, and the last minute of the clock against its ceiling. The strip underneath shows what was holding the card back each second.'], ['Korttisi livenä', 'Kuormitus, kellotaajuus, teho, lämpötila ja muisti sekä viime minuutin kellotaajuus ylärajaansa vasten. Alla oleva nauha näyttää, mikä jarrutti korttia milläkin sekunnilla.']),
      T('gpu-finds', ['What can hold it back', 'The driver, heat, power, the slot, the monitor and more, each read from this PC. Open a row for why it matters and what to do. A row never says clear without a reading.'], ['Mikä voi jarruttaa sitä', 'Ajuri, lämpö, teho, paikka emolevyllä, näyttö ja muut, kukin luettuna tältä koneelta. Avaa rivi, niin näet, miksi sillä on väliä ja mitä tehdä. Rivi ei koskaan sano kunnossa ilman lukemaa.']),
      T('gpu-views', ['Six views', 'Switches holds the Windows and NVIDIA settings. Speed & power measures the card before and after. Per game sets one game at a time, Monitors the refresh rate, and History undoes any of it.'], ['Kuusi näkymää', 'Säätimissä ovat Windows- ja NVIDIA-asetukset. Nopeus ja teho mittaa kortin ennen ja jälkeen. Pelikohtaiset säätää yhtä peliä kerrallaan, Näytöt virkistystaajuutta, ja Historiasta voi perua minkä tahansa.']),
    ] },
    power: { v: 2, tag: { 'power-stage': '[data-tour="pw-stage"]', 'power-finds': '[data-tour="pw-finds"]', 'power-views': '[data-tour="pw-views"]' }, stops: [
      T('power-stage', ['Where the power goes', 'The wall or the battery, the plan Windows is running, and what the CPU and GPU draw, live. Only measured values are shown; the rest says why it is missing.'], ['Minne virta menee', 'Seinä tai akku, Windowsin käyttämä suunnitelma sekä CPU:n ja GPU:n kulutus suorana. Vain mitatut arvot näytetään; puuttuvista kerrotaan syy.']),
      T('power-finds', ['What Jylli noticed', 'Only things the numbers show: a saver plan on a desktop, a worn battery, what keeps the PC awake. Each one has a button that does it, with a way back.'], ['Mitä Jylli huomasi', 'Vain asioita, jotka luvuista näkyvät: säästösuunnitelma pöytäkoneella, kulunut akku, mikä pitää koneen hereillä. Jokaisella on painike, joka tekee sen, ja tie takaisin.']),
      T('power-views', ['Plans, Sleep & wake, Energy', 'Plans compares and switches power plans and tidies the clutter, with every removed plan saved first. Sleep & wake shows what blocks sleep. Energy measures a session in watt-hours and cost.'], ['Suunnitelmat, Lepo ja herätys, Energia', 'Suunnitelmat vertailee ja vaihtaa virtasuunnitelmia ja siivoaa ylimääräiset, jokainen poistettu tallennetaan ensin. Lepo ja herätys näyttää, mikä estää lepotilan. Energia mittaa jakson wattitunteina ja hintana.']),
    ] },
    network: { v: 2, tag: { 'network-stage': '[data-tour="net-stage"]', 'network-checkup': '[data-tour="net-checkup"]', 'network-views': '[data-tour="net-views"]' }, stops: [
      T('network-stage', ['Your connection, drawn as a path', 'This PC, the link, your router, your ISP and the internet, each with the latency it measured. A red node is where the problem is.'], ['Yhteytesi reittinä', 'Tämä kone, yhteys, reitittimesi, operaattorisi ja internet, kukin mitatun viiveensä kanssa. Punainen kohta on se, missä ongelma on.']),
      T('network-checkup', ['Run a checkup', 'One click traces the route, times your DNS and reads your settings. You get a short list of what is wrong, each with a fix.'], ['Aja tarkistus', 'Yksi napsautus jäljittää reitin, mittaa DNS:n nopeuden ja lukee asetuksesi. Saat lyhyen listan siitä, mikä on vialla, ja korjauksen kullekin.']),
      T('network-views', ['Tune, Measure, History', 'Tune holds the DNS resolver and adapter settings, Measure the speed test and a live trace, History every change with undo.'], ['Säädöt, Mittaa, Historia', 'Säädöt sisältää DNS-resolverin ja sovittimen asetukset, Mittaa nopeustestin ja reaaliaikaisen jäljityksen, Historia jokaisen muutoksen peruutusmahdollisuuden kanssa.']),
    ] },
    fixes: { v: 2, tag: { 'fixes-search': '#fix-search-input', 'fixes-list': '.fix-card' }, stops: [
      T('fixes-search', ['Say what you see', 'Search by the symptom, such as no sound or a broken search.'], ['Kerro, mitä näet', 'Hae oireella, esimerkiksi ei ääntä tai haku ei toimi.']),
      T('fixes-list', ['Only for a problem you have', 'Each repair asks first. Running one without a problem gains nothing.'], ['Vain oikeaan ongelmaan', 'Jokainen korjaus kysyy ensin. Ilman ongelmaa ajamisesta ei ole hyötyä.']),
    ] },
    pulse: { v: 2, tag: { 'pulse-hero': '#pulse-hero', 'pulse-river': '#pu-river', 'pulse-limiter': '#pu-limiter' }, stops: [
      T('pulse-hero', ['Pulse is a gaming mode', 'Pick a game and boost it. Pulse tunes timers and cores for the session, lists every step it took and restores everything when you end it.'], ['Pulse on pelitila', 'Valitse peli ja tehosta se. Pulse virittää ajastimet ja ytimet istuntoa varten, listaa jokaisen askeleensa ja palauttaa kaiken, kun lopetat.']),
      T('pulse-river', ['Every frame, measured', 'This river is the last minute of frame times. A hitch is marked with its likely cause. Hover to read a moment.'], ['Jokainen ruutu mitattuna', 'Tämä virta on viimeisen minuutin ruutuajat. Pätkiminen merkitään todennäköisellä syyllään. Vie hiiri päälle, niin näet hetken tiedot.']),
      T('pulse-limiter', ['What is holding you back', 'The Limiter says in one sentence what limits your FPS right now, with the numbers behind it.'], ['Mikä sinua hidastaa', 'Rajoittaja kertoo yhdellä lauseella, mikä rajoittaa FPS:ääsi juuri nyt, ja näyttää luvut sen takana.']),
    ] },
    apps: { v: 2, tag: { 'apps-hero': '.ap-stage', 'apps-gametime': '.ap-gtmini', 'apps-list': '.ap-list' }, stops: [
      T('apps-hero', ['What runs backstage', 'These bars show what your background programs use right now: CPU, memory and video memory. Click a colour to open that program.'], ['Mitä taustalla pyörii', 'Palkit näyttävät, paljonko taustaohjelmasi käyttävät juuri nyt: suoritinta, muistia ja näytönohjaimen muistia. Napsauta väriä avataksesi ohjelman.']),
      T('apps-gametime', ['Game time', 'Turn it on and the programs you choose step back while a game runs, then everything is put back exactly as it was.'], ['Pelitila', 'Ota se käyttöön, niin valitsemasi ohjelmat väistyvät pelin ajaksi ja kaikki palautetaan sen jälkeen täsmälleen ennalleen.']),
      T('apps-list', ['Programs and changes', 'Open a program to see its processes, the few documented changes worth making and how it behaves during a game. Every change is read back and can be undone.'], ['Ohjelmat ja muutokset', 'Avaa ohjelma nähdäksesi sen prosessit, harvat dokumentoidut muutokset ja sen käytös pelin aikana. Jokainen muutos luetaan takaisin ja sen voi perua.']),
    ] },
    fivem: { v: 3, tag: { 'fivem-headline': '.fv-head', 'fivem-run': '.fv-strip', 'fivem-views': '.fv-bar .j-seg' }, stops: [
      T('fivem-headline', ['How it is going', 'One sentence about your FiveM, with the measurement behind it. Below it, the one thing worth doing next.'], ['Missä mennään', 'Yksi lause FiveM-pelistäsi ja sen takana oleva mittaus. Alla se yksi asia, joka kannattaa tehdä seuraavaksi.']),
      T('fivem-run', ['Your last run', 'From start to finish on one line: how long each step of joining took, the frame rate while you played and how it ended. Read from the FiveM log.'], ['Viimeisin käynnistys', 'Alusta loppuun yhdellä viivalla: kauanko liittymisen vaiheet kestivät, ruudunpäivitys pelin aikana ja miten se päättyi. Luetaan FiveM:n lokista.']),
      T('fivem-views', ['The rest', 'Performance, graphics, the route to your server, your mods and repairs. Every change is backed up and can be undone.'], ['Loput', 'Suorituskyky, grafiikka, reitti palvelimelle, modit ja korjaukset. Jokainen muutos varmuuskopioidaan ja sen voi perua.']),
    ] },
    latency: { v: 2, tag: { 'latency-chart': '.lt-stage .lt-chart', 'latency-culprits': '.lt-cul', 'latency-record': '.lt-bar .j-seg' }, stops: [
      T('latency-chart', ['One needle a second', 'Each needle is the longest driver routine of that second. The dashed lines mark long and severe stalls, the solid one a whole frame.'], ['Yksi neula sekunnissa', 'Jokainen neula on sen sekunnin pisin ajurirutiini. Katkoviivat merkitsevät pitkät ja vakavat pysähdykset, yhtenäinen viiva yhtä ruutua.']),
      T('latency-culprits', ['Who is taking the time', 'Drivers by their longest routine. Open one to see what it is, what usually helps and where its settings are.'], ['Kuka vie ajan', 'Ajurit pisimmän rutiinin mukaan. Avaa ajuri, niin näet, mikä se on, mikä yleensä auttaa ja missä sen asetukset ovat.']),
      T('latency-record', ['Record and compare', 'Under Recordings, measure while you play, change one thing, record again and compare the two.'], ['Tallenna ja vertaa', 'Tallenteet-näkymässä mittaat pelatessa, muutat yhden asian, tallennat uudelleen ja vertaat.']),
    ] },
    replay: { v: 3, tag: { 'replay-timeline': '#replay-list' }, stops: [
      T('replay-timeline', ['Past sessions', 'Each gaming session is saved here. Choose one to see its frame rate, temperatures and load, compare it with your previous session of that game, and read what we noticed.'], ['Aiemmat istunnot', 'Jokainen pelisessio tallentuu tänne. Valitse yksi, niin näet sen kuvataajuuden, lämpötilat ja kuorman, voit verrata sitä saman pelin edelliseen istuntoon ja lukea havaintomme.']),
    ] },
    cleanup: { v: 3, tag: { 'cleanup-hero': '.cu-stage', 'cleanup-categories': '.cu-lanes' }, stops: [
      T('cleanup-hero', ['How much can go', 'The ring is measured the moment you open the tab: what is safe to clear, what is worth a look, and how much of your drive it is. Nothing is deleted until you press Clean.'], ['Kuinka paljon voi poistua', 'Rengas mitataan heti, kun avaat välilehden: mikä on turvallista poistaa, mikä kannattaa katsoa ja kuinka suuri osa levystäsi se on. Mitään ei poisteta ennen kuin painat Siivoa.']),
      T('cleanup-categories', ['Three lanes, one rule', 'Safe items are ticked and rebuild by themselves. Worth a look costs a slower first launch. Permanent items can never be undone, so each needs a long press. Files that look like yours are always kept.'], ['Kolme kaistaa, yksi sääntö', 'Turvalliset on valittu ja rakentuvat itsestään uudelleen. Katsomisen arvoiset hidastavat ensimmäistä käynnistystä. Pysyviä ei voi perua, joten jokainen vaatii pitkän painalluksen. Omilta näyttävät tiedostot jätetään aina rauhaan.']),
    ] },
    debloat: { v: 2, tag: { 'debloat-list': '.db-stage', 'debloat-for': '.db-intents', 'debloat-shield': '#db-protect' }, stops: [
      T('debloat-list', ['What Windows added', 'Apps, services, background tasks and ads on this PC, measured. Everything in Safe to remove is ticked; Remove only works while you hold the button.'], ['Mitä Windows lisäsi', 'Tämän koneen sovellukset, palvelut, taustatehtävät ja mainokset mitattuina. Turvallista poistaa -kohdat on valittu; poisto toimii vain painiketta pitämällä.']),
      T('debloat-for', ['Tell it what this PC is for', 'Printer, Bluetooth and Xbox are detected. Change a chip and the lists update at once, so things you use stay in Kept.'], ['Kerro, mihin tätä konetta käytetään', 'Tulostin, Bluetooth ja Xbox tunnistetaan. Muuta valintaa, niin listat päivittyvät heti ja käyttämäsi pysyy Säilytetään-listalla.']),
      T('debloat-shield', ['Keep Xbox and Store', 'On by default, so removing apps never breaks games or the Store.'], ['Säilytä Xbox ja Store', 'Oletuksena päällä, jotta sovellusten poisto ei riko pelejä tai kauppaa.']),
    ] },
    startup: { v: 2, tag: { 'startup-impact': '#su-stage', 'startup-list': '#su-list', 'startup-search': '#su-tools' }, stops: [
      T('startup-impact', ['What starts with Windows', 'Every program that starts with Windows, your last boot time and how much each one weighs. Switch off the ones marked worth switching off in one click.'], ['Mikä käynnistyy Windowsin mukana', 'Kaikki Windowsin mukana käynnistyvät ohjelmat, viimeisin käynnistysaika ja kunkin paino. Sammuta sammuttamisen arvoiset yhdellä napsautuksella.']),
      T('startup-search', ['Find a program', 'Search by name or filter by what needs a look. Open a program to see what it costs and when it starts.'], ['Etsi ohjelma', 'Hae nimellä tai suodata sen mukaan, mikä vaatii huomiota. Avaa ohjelma nähdäksesi, mitä se maksaa ja milloin se käynnistyy.']),
      T('startup-list', ['Switch programs off or delay them', 'Use the switch to turn a program off in the Windows Startup apps list. It stays installed, and Undo puts it back. Delay starts it a little after sign-in.'], ['Sammuta ohjelmia tai viivästä niitä', 'Kytkimellä ohjelma sammutetaan Windowsin omassa Käynnistyssovellukset-listassa. Se pysyy asennettuna, ja Kumoa palauttaa sen. Viive käynnistää sen hieman kirjautumisen jälkeen.']),
    ] },
    diagnostics: { v: 2, stops: [
      T('diagnostics-scan', ['Run a checkup', 'A quick checkup reads your system and changes nothing. A deep one also verifies Windows files and tests thermals and memory.'], ['Aja tarkistus', 'Nopea tarkistus lukee järjestelmän eikä muuta mitään. Syvä tarkistus varmistaa myös Windowsin tiedostot ja testaa lämpötilat ja muistin.']),
      T('diagnostics-results', ['Findings with evidence', 'Every problem shows what was measured and where it came from, and offers a fix or a shortcut to the right tab.'], ['Löydökset todisteineen', 'Jokaisesta ongelmasta näkyy, mitä mitattiin ja mistä tieto tuli, sekä korjaus tai oikotie oikealle välilehdelle.']),
      T('diagnostics-drivers', ['Drivers and devices', 'Devices with errors and outdated drivers. We only list them; installing is up to you.'], ['Ajurit ja laitteet', 'Virheelliset laitteet ja vanhentuneet ajurit. Listaamme ne vain; asennus on sinun päätettävissäsi.']),
    ] },
    processes: { v: 3, tag: { 'processes-hogs': '.px-rail', 'processes-list': '.px-list', 'processes-filter': '.px-tools' }, stops: [
      T('processes-hogs', ['Busy right now', 'Programs using the most CPU. Freeze one to pause it without closing it; it wakes up when your game closes.'], ['Kuormittaa nyt', 'Eniten suoritinta käyttävät ohjelmat. Jäädytys keskeyttää ohjelman sulkematta sitä, ja se herää, kun peli sulkeutuu.']),
      T('processes-filter', ['Find a program', 'Search by name or PID, and switch between whole programs and single processes. Press a name to see what it is.'], ['Etsi ohjelma', 'Hae nimellä tai PID:llä ja vaihda ohjelmien ja yksittäisten prosessien välillä. Paina nimeä nähdäksesi, mikä se on.']),
      T('processes-list', ['What is protected', 'Windows, security and anti-cheat processes cannot be ended or frozen. Ending any program loses its unsaved work.'], ['Mikä on suojattu', 'Windowsin, suojauksen ja huijauksenestön prosesseja ei voi lopettaa eikä jäädyttää. Ohjelman lopettaminen hävittää sen tallentamattomat tiedot.']),
    ] },
    bios: { v: 2, tag: { 'bios-head': '.bs-head', 'bios-views': '[data-tour="bs-views"]' }, stops: [
      T('bios-head', ['What your BIOS is set to', 'Jylli reads your firmware and says what is worth changing. Nothing is changed by looking.'], ['Mitä BIOSiin on asetettu', 'Jylli lukee laiteohjelmiston ja kertoo, mitä kannattaa muuttaa. Katsominen ei muuta mitään.']),
      T('bios-views', ['The BIOS visit', 'Make a list, restart into the BIOS, and afterwards see what really took effect.'], ['BIOS-käynti', 'Tee lista, käynnistä BIOSiin ja katso jälkeenpäin, mikä todella tuli voimaan.']),
    ] },
    scheduler: { v: 1, tag: { 'scheduler-create': '#sd-compose', 'scheduler-tasks': '#sd-routines' }, stops: [
      T('scheduler-create', ['Schedule a task', 'Pick what to run and when, such as a cleanup every Sunday.'], ['Ajasta tehtävä', 'Valitse mitä ajetaan ja milloin, esimerkiksi siivous joka sunnuntai.']),
      T('scheduler-tasks', ['Your tasks', 'Scheduled tasks are listed here and can be removed at any time.'], ['Tehtäväsi', 'Ajastetut tehtävät näkyvät tässä, ja ne voi poistaa milloin tahansa.']),
    ] },
    restore: { v: 1, tag: { 'restore-create': '#rs-stage', 'restore-list': '#rs-list' }, stops: [
      T('restore-create', ['Create a restore point', 'A snapshot of Windows you can return to. Jylli Tool checks in Windows that it really exists.'], ['Luo palautuspiste', 'Tilannevedos Windowsista, johon voit palata. Jylli Tool varmistaa Windowsista, että se todella on olemassa.']),
      T('restore-list', ['Roll back', 'Open a point to see what it would undo, then restore it if something goes wrong. Your files stay as they are.'], ['Palaa takaisin', 'Avaa piste nähdäksesi, mitä se kumoaisi, ja palauta se, jos jokin menee pieleen. Tiedostosi pysyvät ennallaan.']),
    ] },
    history: { v: 4, tag: { 'history-journal': '.hs-stage' }, stops: [
      T('history-journal', ['Undo one, some or all', 'Every change with the value before and after. Undo a single one, a batch or a session.'], ['Kumoa yksi, erä tai kaikki', 'Jokainen muutos ennen- ja jälkeen-arvoineen. Kumoa yksittäinen, erä tai istunto.']),
    ] },
    settings: { v: 2, stops: [
      { sel: '.md-switch', en: { t: 'Simple or Advanced', b: 'Switch views here at any time. Nothing you set is lost.' }, fi: { t: 'Helppo vai Laaja', b: 'Vaihda näkymää tästä milloin vain. Asetukset säilyvät.' } },
      T('settings-general', ['Language and startup', 'The search at the top finds any setting.'], ['Kieli ja käynnistys', 'Yläreunan haku löytää minkä tahansa asetuksen.']),
      T('settings-tours', ['See this again', 'Show the tours again, or run the welcome from the start.'], ['Katso uudelleen', 'Näytä kierrokset uudelleen tai aja tervetulo alusta.']),
    ] },
    devices: { v: 1, stops: [
      { sel: '.dv-dots', en: { t: 'What the dots mean', b: 'Green was read from the device, orange is a likely answer, red could not be read.' }, fi: { t: 'Mitä pisteet tarkoittavat', b: 'Vihreä on luettu laitteelta, oranssi on todennäköinen, punaista ei voitu lukea.' } },
      { sel: '.dv-card[data-cat="mouse"]', en: { t: 'Check your mouse', b: 'Open it to measure how often it reports while you move it.' }, fi: { t: 'Testaa hiiri', b: 'Avaa se ja mittaa, kuinka usein hiiri raportoi, kun liikutat sitä.' } },
    ] },
    compete: { v: 1, stops: [
      T('compete-stage', ['One game, the whole PC', 'Pick the game. We show what its own recordings say holds it back.'], ['Yksi peli, koko kone', 'Valitse peli. Näytämme, mikä sen omien tallenteiden mukaan rajoittaa sitä.']),
      T('compete-plan', ['Every change, before it happens', 'Each one says whether it was measured on this PC, is known to help, or is not measured yet.'], ['Jokainen muutos etukäteen', 'Jokaisesta näet, onko se mitattu tällä koneella, tiedetäänkö sen auttavan vai onko se vielä mittaamatta.']),
      T('compete-go', ['Press it and play', 'Everything is put back when the game closes, and the result is shown here.'], ['Paina ja pelaa', 'Kaikki palautetaan, kun peli sulkeutuu, ja tulos näkyy tässä.']),
    ] },
    games: { v: 2, stops: [
      T('ga-stage', ['Your games at a glance', 'How many of your installed games are tuned, what you played last, and one button for the next step. Watching for games to start is switched on here.'], ['Pelisi yhdellä silmäyksellä', 'Kuinka monta asennettua peliäsi on viritetty, mitä pelasit viimeksi ja yksi painike seuraavaan vaiheeseen. Pelien käynnistymisen seuranta kytketään päälle tästä.']),
      T('ga-grid', ['Everything installed, found for you', 'Steam, Epic, Xbox and games you add yourself. Search, filter and sort. Covers come from files already on this PC, nothing is downloaded.'], ['Kaikki asennetut, löydettynä puolestasi', 'Steam, Epic, Xbox ja itse lisäämäsi pelit. Hae, suodata ja järjestä. Kannet tulevat tämän koneen omista tiedostoista, mitään ei ladata.']),
      T('ga-detail', ['One game at a time', 'Play it, tune it, see how it ran. Every change is read back from Windows and can be undone. A guessed program file is never changed until you confirm it.'], ['Yksi peli kerrallaan', 'Pelaa, viritä, katso miten se pyöri. Jokainen muutos luetaan takaisin Windowsista ja sen voi perua. Arvattua ohjelmatiedostoa ei muuteta ennen kuin vahvistat sen.']),
      T('ga-views', ['Library, Play history, Automation, History', 'Play history shows only sessions Jylli really recorded. Automation applies a profile when a game starts. History lists every change with its own undo.'], ['Kirjasto, Pelihistoria, Automaatio, Historia', 'Pelihistoria näyttää vain sessiot, jotka Jylli oikeasti tallensi. Automaatio ottaa profiilin käyttöön pelin käynnistyessä. Historia listaa jokaisen muutoksen omalla peruutuksellaan.']),
    ] },
    personalize: { v: 2, stops: [
      T('lk-stage', ['Your desktop, as a model', 'Point at a theme and it shows here first. Nothing in Windows changes until you press the button.'], ['Työpöytäsi pienoismallina', 'Osoita teemaa, niin se näkyy ensin tässä. Windowsissa mikään ei muutu ennen kuin painat painiketta.']),
      T('lk-desktops', ['Ready-made desktops', 'A whole setup in one go. Each card lists every change and what it uses in the background.'], ['Valmiit työpöydät', 'Koko asetelma kerralla. Jokainen kortti näyttää kaikki muutokset ja taustamuistin käytön.']),
      T('lk-areas', ['Or change one thing', 'Pick a part of Windows, or search. Effects for the taskbar and Start are downloaded only if you ask.'], ['Tai muuta yhtä asiaa', 'Valitse Windowsin osa tai hae. Tehtäväpalkin ja Käynnistä-valikon tehosteet ladataan vain pyynnöstäsi.']),
      T('lk-acts', ['Try, then decide', 'Every change is shown for 15 seconds. Keep it, or it goes back by itself. "Put everything back" returns your own settings.'], ['Kokeile ja päätä', 'Jokainen muutos näkyy 15 sekuntia. Säilytä se, tai se palautuu itsestään. "Palauta kaikki" tuo omat asetuksesi takaisin.']),
    ] },
    premium: { v: 1, stops: [
      T('pm-head', ['Everything Premium opens', 'Each feature has its own mark. You will see the same mark on the switch, button or tab where the feature lives.'], ['Kaikki, mitä Premium avaa', 'Jokaisella ominaisuudella on oma merkkinsä. Näet saman merkin kytkimessä, painikkeessa tai välilehdellä, jossa ominaisuus on.']),
      T('pm-first', ['Lit means new to you', 'A lit mark is something you have not opened yet. After that it stays, only quieter.'], ['Valaistu tarkoittaa uutta', 'Valaistu merkki on jotain, mitä et ole vielä avannut. Sen jälkeen se jää, mutta hillitympänä.']),
    ] },
    prolock: { v: 2, stops: [
      T('prolock-card', ['This page is part of Premium', 'The rest of the app is fully yours. Premium adds this page and the advanced controls behind it, and one purchase covers all of them.'], ['Tämä sivu kuuluu Premiumiin', 'Muu sovellus on täysin käytössäsi. Premium lisää tämän sivun ja sen taakse jäävät edistyneet säätimet, ja yksi ostos kattaa ne kaikki.']),
      T('prolock-cta', ['When you are ready', 'This opens the store in your browser. Nothing is purchased here.'], ['Kun olet valmis', 'Tämä avaa kaupan selaimessa. Mitään ei osteta täällä.']),
    ] },
  }
})(typeof window !== 'undefined' ? window : globalThis)
