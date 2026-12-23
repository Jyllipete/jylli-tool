// Words that are drawn into the README pictures. Everything else on the page is real text in README.md / README.fi.md.
module.exports = {
  en: {
    head1: 'Proof,', head2: 'not promises.',
    sub: 'Windows tuning for gamers that measures, verifies and undoes.',
    again: 'Measure again and keep only what helped',
    steps: [
      ['Measure', 'Read what this PC is actually doing.'],
      ['Change', 'You see the list before anything happens.'],
      ['Verify', 'The setting is read back from Windows.'],
      ['Undo', 'The earlier value is kept in a journal.'],
    ],
  },
  fi: {
    head1: 'Näyttöä,', head2: 'ei lupauksia.',
    sub: 'Pelaajan Windows-säädöt: mitataan, varmistetaan ja voidaan kumota.',
    again: 'Mittaa uudelleen ja pidä vain se, mistä oli hyötyä',
    steps: [
      ['Mittaa', 'Katso, mitä kone oikeasti tekee.'],
      ['Muuta', 'Näet listan ennen kuin mitään tapahtuu.'],
      ['Varmista', 'Asetus luetaan takaisin Windowsista.'],
      ['Kumoa', 'Aiempi arvo säilyy muutoslokissa.'],
    ],
  },
}
