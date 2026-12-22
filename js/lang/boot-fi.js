// Käynnistystarkistuksen tekstit (ryhmä `boot`). Nimet kuten CPU, GPU, RAM, VRAM, BIOS ja Windows pysyvät sellaisinaan.
globalThis.LANG = globalThis.LANG || { en: {}, fi: {} }
LANG.fi.boot = {
  tagScanning: 'Luetaan tietokonettasi',
  tagRemembered: 'Tervetuloa takaisin — tarkistetaan, ettei mikään muuttunut',
  tagDone: 'Tietokoneesi tunnistettu',
  trust: 'Vain lukeva tarkistus. Mitään ei muuteta tietokoneellasi.',
  lblDisplay: 'Näyttö',
  lblBoard: 'Emolevy',
  lblOs: 'Järjestelmä',
  reading: 'Luetaan…',
  waiting: 'Odotetaan…',
  remembered: 'muistettu',
  verified: 'vahvistettu',
  unavailable: 'Ei saatavilla, ohitettu',
  slow: 'Tämä tietokone vastaa hitaasti. Luetaan yhä: {what}.',
  continueNow: 'Jatka nyt',
  threads: '{n} säiettä',
  driver: 'Ajuri {v}',
  build: 'Koontiversio {n}',
  admin: 'Järjestelmänvalvoja',
  standard: 'Tavallinen käyttäjä',
  signature: 'Koneen tunniste',
  rigHighDesktop: 'Tehokas pöytäkone',
  rigMidDesktop: 'Keskiluokan pöytäkone',
  rigEntryDesktop: 'Perustason pöytäkone',
  rigHighLaptop: 'Tehokas kannettava',
  rigMidLaptop: 'Keskiluokan kannettava',
  rigEntryLaptop: 'Perustason kannettava',
  pFirst: 'Valmis hiomaan tämän koneen.',
  pSame: 'Sama kone kuin viime käynnistyksellä.',
  pChanged: 'Muuttunut edellisestä käynnistyksestä: {list}',
  pApplied: '{n} säätöä käytössä',
  pOptToday: 'Optimoitu tänään',
  pOptDays: 'Viimeksi optimoitu {n} päivää sitten',
  ariaRow: '{label}: {value}',
  ariaDone: 'Tarkistus valmis',
}

// Singular forms (used when the count is 1).
Object.assign(LANG.fi.boot, {
  pApplied_1: "1 säätö käytössä",
  pOptDays_1: "Viimeksi optimoitu 1 päivä sitten",
})
