## Jylli Tool [versio]
Kuusi osa-aluetta rakennettu uudelleen, paljon osaavampi Auto-optimointi, syöteviive Toistossa ja pitkä lista korjauksia. **Päivitäthän: tämä versio korjaa virheitä, jotka saattoivat poistaa omia tiedostojasi.**

### Tärkeät korjaukset
- Windows.old-kansion poisto saattoi seurata linkkejä käytössä olevaan järjestelmään. Nyt se käyttää Windowsin omaa siivousta
- "Sovellusten jäännöskansiot" saattoi tarjota poistettavaksi oikeita sovellustietoja (esimerkiksi .minecraft tai OBS:n näkymät). Nyt tarjotaan vain tyhjiä tai pelkkiä lokeja sisältäviä kansioita
- Jo käytössä olevien säätöjen tarkistus ei toiminut. Nyt toimii, samoin neljä verkkokortin säätöä, NVIDIA-paneelin varatapa ja Wi-Fi-verkon nimen haku
- Kirjaimet kuten ä ja ö saattoivat sotkeutua, jolloin Kumoa saattoi palauttaa väärän arvon
- "Käyttämättömät laitteet" saattoi valita valmiiksi laitteen, joka oli kiinni koneessa

### Uudistettu
- **BIOS:** kartta emolevystäsi, nykyiset asetuksesi, kaikkia säikeitä käyttävä muistitesti ja historia. Premium: ohjattu BIOS-käynti, joka näyttää mitkä muutokset oikeasti tulivat voimaan, sekä varoitus, jos nollaus tai päivitys kytki asetuksesi pois
- **GPU:** mikä korttiasi jarruttaa, NVIDIA-ajurin asetukset kumottavina, nopeustesti ja pelikohtaiset asetukset, myös FiveM. Premium: tehorajan haku ja pelikohtaiset ajuriasetukset
- **CPU & Muisti:** tarkistuslista siitä, mikä voi jarruttaa konetta, uudet korjauskytkimet, nopeustesti ennen ja jälkeen, pelikohtaiset asetukset ja hiljainen ajo
- **Windows:** Quality of Life on nyt osa tätä välilehteä. Valitse tavoitteen mukaan, näe mitä Jyllin ulkopuolella on muuttunut, tarkista taustakuorma ja tallenna tai lataa asetustiedosto. Uudet kytkimet läpinäkyvyydelle, pienoisohjelmille, Lopeta tehtävä -toiminnolle ja tiedostopäätteille
- **FiveM:** Yleiskuva viimeisimmästä käynnistyksestä, Suorituskyky, Grafiikka, Yhteys, Modit ja Korjaus. Esiasetukset vain laskevat asetuksia
- **Auto-optimointi:** yksi tehostuspainike, nopeampi skannaus, testi ennen ja jälkeen sekä koneellesi sovitetut peliasetukset. Turvallisempi siivous ja kumoaminen. Premium: live-säätö, peliasetukset ja Maksimitila, jossa valinnainen NVIDIA-tehoraja

### Uutta
- Syöteviive Toistossa (koneen osuus, ilman hiirtä ja näyttöä)
- Toisto näyttää, rajoittiko ruudunpäivitystä prosessori vai näytönohjain, ja mikä muuttui pelikertojen välillä
- Varoitus, kun peli hidastuu selvästi jonkin muutoksen jälkeen
- Live-säätö (Premium) toimii nyt myös FPS-rajoitetuissa peleissä, ja sen voi kytkeä päälle kesken pelin
- Bloatware: 21 palvelua lisää ja Palvelut-näkymä, josta ne saa takaisin päälle

### Parannukset
- Etusivu näyttää, mitä live-säätö todisti, ja sieltä pääsee Auto-optimointiin
- Haku löytää kaikki välilehdet, myös Auto-optimoinnin
- Tekstit rivittyvät eivätkä katkea, ja pienet tekstit ovat isompia
- Tilarivi toimii joka sivulla ja vaihtaa kielen heti
- Pulse ei koskaan laske FiveM:n, pelisyötteen tai ajuriprosessien prioriteettia

### Korjaukset
- Muun kuin englanninkielisen Windowsin ongelmat: Kumoa, verkkotarkistukset, näytönohjaimen kuormitus, järjestelmän kunnon ja tiedostotarkistuksen tulokset sekä kansioiden käyttöoikeudet
- Kumoa ei enää poista omaa commandline.txt- tai user.js-tiedostoasi eikä kirjoita rekisteriin väärää arvoa
- Vähemmän vääriä varoituksia pois kytketyistä laitteista, käynnistystehtävistä, käynnistysasetuksista ja peittokuvista
- Pelien ja FiveM:n asetustiedostot säilyttävät alkuperäisen merkistönsä
- GTA V Legacy ja Enhanced, Siege X sekä Steam- ja Xbox-pelit tunnistetaan paremmin
- Ohjelmien ja laitteiden poisto kertoo, mitä oikeasti tapahtui
- Etusivulla näkyi viimeisimmän pelin nimen sijaan [object Object]
- Puuttuvat tekstit, Sovellukset-välilehden ahtaat sarakkeet, desimaalipilkku sähkön hinnassa, heittomerkki käyttäjänimessä ja hidas sulkeminen

### Poistettu
- Lisäasetukset-tila, vanha profiilien hallinta, Arma Reforgerin asetusikkuna, Session Coach, Tweak Insights ja muita käyttämättömiä toimintoja
