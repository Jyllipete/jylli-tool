'use strict'
// Järjestelmä > Prosessit (ryhmä proc2). Perheet: view_ bn_ bnS_ v_ vS_ prot_ ok_ okS_ part_ fail_ why_. `_1` = yksikkö.
LANG.fi.proc2 = {
  view_programs: 'Ohjelmat', view_all: 'Kaikki prosessit', filter: 'Hae nimellä tai PID:llä', refresh: 'Päivitä', pause: 'Keskeytä päivitys', unpause: 'Jatka päivitystä', retry: 'Yritä uudelleen',
  tableCaption: 'Käynnissä olevat ohjelmat sekä niiden CPU- ja muistinkäyttö. Sarakeotsikot järjestävät listan.', colProgram: 'Ohjelma', colProcess: 'Prosessi', colRam: 'Muisti', colState: 'Tila', colActions: 'Toiminnot',
  countPrograms: '{n} ohjelmaa', countProcesses: '{n} prosessia', countFiltered: '{n}/{total} näkyvissä', showAll: 'Näytä kaikki {n}', showLess: 'Näytä vähemmän',

  eyeScan: 'Luetaan konetta', eyeFail: 'Ei luettu', eyeLive: 'Reaaliaikainen', eyeGame: 'Peli on käynnissä: luetaan harvemmin', eyePaused: 'Päivitys keskeytetty',
  vScan: 'Katsotaan, mitä on käynnissä', vScanS: 'Jokainen prosessi luetaan kerran. Mitään ei muuteta.',
  vFail: 'Käynnissä olevia ohjelmia ei voitu lukea', vFailS: 'Windows ei vastannut. Mitään ei muutettu.',
  v_calm: 'Mikään ei rasita konetta', vS_calm: 'Lopeta jumiutunut ohjelma tai jäädytä peliä haittaava. Jäädytetyt ohjelmat heräävät itsestään jälkikäteen.',
  v_cpu: '{name} käyttää {pct} % suorittimesta', vS_cpu: 'Suoritin on lähes täynnä. Jäädytä ohjelma tauolle tai lopeta se, jos se on jumissa.',
  v_ram: 'Muisti on {pct} % täynnä', vS_ram: '{name} varaa eniten, {mem}. Jäädyttäminen ei vapauta muistia, ohjelman sulkeminen vapauttaa.',
  v_frozen: '{n} ohjelmaa on jäädytetty', v_frozen_1: '{name} on jäädytetty', vS_frozen: 'Jäädytetyt ohjelmat eivät käytä suoritinta. Ne jatkavat, kun peli sulkeutuu, kun Jylli Tool suljetaan tai kun painat Jatka.',
  factProcs: '{n} prosessia',

  railT: 'Kuormittaa juuri nyt', railS: 'Jäädytys keskeyttää ohjelman sulkematta sitä. Jätä rauhaan ohjelmat, joita et tunne.', railNone: 'Yksikään jäädytettävä ohjelma ei käytä vähintään {pct} % suorittimesta.',
  liveFrozen: 'Jäädytetty: {names}', liveNoneFrozen: 'Yhtään ohjelmaa ei ole jäädytetty.',

  freeze: 'Jäädytä', resume: 'Jatka', end: 'Sulje', protected: 'Suojattu', close: 'Sulje', cancel: 'Peruuta', running: 'Käynnissä', resumeAll: 'Jatka kaikki',
  freezeA: 'Jäädytä {name}', freezeLockedA: 'Jäädytä {name} (Premium)', resumeA: 'Jatka ohjelmaa {name}', endA: 'Sulje {name}', detailsA: 'Lisätiedot: {name}',
  tagFrozen: 'Jäädytetty', tagSuspended: 'Keskeytetty', tagSuspendedTip: 'Windowsin tai toisen työkalun keskeyttämä, ei Jylli Toolin', nProcesses: '{n} prosessia', processList: 'Ohjelman prosessit', moreProcesses: '{n} prosessia ei näytetä.',
  prot_system: 'Windowsin prosessi. Sen lopettaminen tai jäädyttäminen voi jumittaa työpöydän, äänet tai koko koneen.',
  prot_security: 'Osa Windowsin suojausta. Jylli Tool ei koskaan lopeta eikä jäädytä sitä.',
  prot_anticheat: 'Huijauksenesto-ohjelma. Sen lopettaminen tai jäädyttäminen voi sulkea pelin tai merkitä tilisi.',
  prot_self: 'Osa Jylli Toolia.',
  aboutApp: '{role}, valmistaja {vendor}.', aboutUnknown: 'Jylli Tool ei tunne tätä ohjelmaa. Selvitä nimi ennen kuin lopetat sen.',

  killT: 'Suljetaanko {name}?', killS: 'Ohjelman {n} osaa sulkeutuu heti. Tallentamaton työ häviää.', killS_1: 'Ohjelma sulkeutuu heti. Tallentamaton työ häviää.',
  killKept: '{n} suojattua prosessia jätetään käyntiin.', killKept_1: '1 suojattu prosessi jätetään käyntiin.', killUnknown: 'Jylli Tool ei tunne tätä ohjelmaa. Lopeta se vain, jos tiedät mikä se on.', killGo: 'Lopeta nyt',

  ok_kill: '{name} lopetettu', okS_kill: 'Windows vahvisti, että se sulkeutui.', ok_freeze: '{name} jäädytetty', okS_freeze: 'Se jatkaa, kun peli sulkeutuu tai Jylli Tool suljetaan.',
  ok_thaw: '{n} prosessia jatkaa', ok_thaw_1: 'Prosessi jatkaa', okS_thaw: 'Toimii taas normaalisti.', nothingFrozen: 'Mitään ei ollut jäädytetty',
  part_kill: '{n}/{total} prosessia lopetettu', part_freeze: '{n}/{total} prosessia jäädytetty', part_thaw: '{n}/{total} prosessia jatkaa',
  fail_kill: 'Ei voitu lopettaa: {name}', fail_freeze: 'Ei voitu jäädyttää: {name}', fail_thaw: 'Jatkaminen epäonnistui',
  why_protected: 'Se on suojattu, joten Jylli Tool ei koskenut siihen.', why_denied: 'Windows kieltäytyi. Ohjelma voi vaatia korkeammat oikeudet tai suojata itsensä.', why_gone: 'Se oli jo sulkeutunut.',
  why_mismatch: 'Ohjelma vaihtui listan lukemisen jälkeen, joten siihen ei koskettu. Yritä uudelleen.', why_left: 'Windows hyväksyi pyynnön, mutta ohjelma on yhä käynnissä.',
  why_failed: 'Windows ei vastannut ajoissa.', why_invalid: 'Ei mitään, mihin toiminto olisi voinut kohdistua.', why_noSave: 'Jylli Tool ei voinut kirjata muutosta, joten mitään ei jäädytetty.',
  premiumT: 'Jäädytys on Premium-ominaisuus', premiumS: 'Ohjelmien lopettaminen ja jäädytettyjen jatkaminen ovat maksuttomia.',

  bn_stale: 'Päivitys epäonnistui', bnS_stale: 'Lista näyttää viimeisimmän onnistuneen lukeman.',
  bn_frozen: '{n} prosessia on jäädytetty', bn_frozen_1: '1 prosessi on jäädytetty', bnS_frozen: 'Ne jatkavat, kun peli sulkeutuu tai Jylli Tool suljetaan.',
  bn_admin: 'Ei järjestelmänvalvojan oikeuksia', bnS_admin: 'Windows voi kieltäytyä lopettamasta tai jäädyttämästä joitakin ohjelmia.',
  bn_cpu: 'Suorittimen käyttöä ei voitu lukea', bnS_cpu: 'Windowsin suorituskykylaskurit eivät vastanneet. Muisti ja toiminnot toimivat silti.',
}

// Singular forms (used when the count is 1).
Object.assign(LANG.fi.proc2, {
  countPrograms_1: "1 ohjelma",
  countProcesses_1: "1 prosessi",
  factProcs_1: "1 prosessi",
  nProcesses_1: "1 prosessi",
  moreProcesses_1: "1 prosessia ei näytetä.",
})
