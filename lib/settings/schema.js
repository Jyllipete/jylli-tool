// The only list of user settings the Settings tab shows. A setting that is not listed here is not shown, searched, exported, imported or reset.
// UMD: main.js sanitizes saves with it, the page builds its rows from it, tests check it. Pure data, no I/O.
// Text lives in LANG: `label` / `desc` are [group, key] pairs (group 'ui' = tUI, anything else = tG).
;(function (root) {
  'use strict'

  const SECTIONS = ['general', 'appearance', 'sound', 'gaming', 'sensors', 'discord', 'account', 'privacy', 'about']
  const SECTION_ICONS = { general: 'sliders', appearance: 'palette', sound: 'volume-high', gaming: 'gamepad', sensors: 'microchip', discord: 'tower-broadcast', account: 'circle-user', privacy: 'user-shield', about: 'circle-info' }

  // The themes (docs/redesign/01-design-spec.md section 4). A theme changes colour; Liquid Glass also changes the layout (js/glass/).
  const THEME_IDS = ['jylli', 'fern', 'mauve', 'ultramarine', 'fog', 'apricot', 'moss', 'dusk', 'glass']
  // Old preset ids read from older settings files and backups: they become the nearest new theme when read (never written again).
  const THEME_ALIASES = { violet: 'jylli', neon: 'jylli', liquid: 'glass', forest: 'fern', rose: 'mauve', midnight: 'ultramarine', slate: 'dusk', amber: 'apricot' }

  /**
   * type:      bool | enum | color (hex string, or null = the theme's own accent)
   * def:       what a fresh install does
   * order:     the order a reset or an import applies changes in (a theme clears the accent, so the accent comes after it)
   * export:    false = never written to or read from a backup file
   * reset:     false = a reset leaves it alone
   * track:     false = no "changed from default" mark (the default depends on how the app was set up)
   * premium:   only a Premium account can turn it on
   * machine:   changes something outside the app on this PC (said so in the import preview)
   * presence:  stored by main inside settings.discordPresence
   */
  const S = (key, section, type, def, label, desc, extra) => Object.assign({ key, section, type, def, label, desc, order: 50, export: true, reset: true, track: true, premium: false, machine: false }, extra || {})
  const ui = k => ['ui', k]
  const st = k => ['settings2', k]

  const LIST = [
    S('language', 'general', 'enum', 'en', ui('language'), st('d_language'), { values: ['en', 'fi'], order: 99, reset: false, track: false, words: 'language kieli english suomi finnish englanti' }),
    S('experienceMode', 'general', 'enum', 'simple', ui('modeLabel'), ui('modeDesc'), { values: ['simple', 'advanced'], export: false, reset: false, track: false, words: 'simple advanced beginner mode view helppo laaja näkymä tila' }),
    S('startAtLogin', 'general', 'bool', false, ui('settingsStartup'), ui('settingsStartupDesc'), { order: 10, machine: true, words: 'startup boot autostart login käynnistys windows' }),
    S('startInTray', 'general', 'bool', false, ui('settingsStartInTray'), ui('settingsStartInTrayDesc'), { order: 11, machine: true, words: 'tray background minimized ilmaisinalue tausta' }),
    S('hideOnGame', 'general', 'bool', false, ui('settingsHideOnGame'), ui('settingsHideOnGameDesc'), { words: 'hide game fullscreen tray piilota peli' }),
    S('applyMode', 'general', 'enum', 'immediate', ui('applyMode'), ui('applyModeDesc'), { values: ['immediate', 'review'], words: 'apply review confirm queue käytä tarkista' }),

    S('theme', 'appearance', 'enum', 'jylli', st('theme'), st('themeHint'), { values: THEME_IDS, aliases: THEME_ALIASES, order: 20, words: 'theme colour color fern mauve ultramarine fog apricot moss dusk liquid glass lasi teema väri' }),
    S('colorScheme', 'appearance', 'enum', 'dark', ui('colorScheme'), ui('colorSchemeDesc'), { values: ['system', 'dark', 'light'], words: 'dark light scheme tumma vaalea' }),
    S('glassBackdrop', 'appearance', 'enum', 'grove', st('glassBackdrop'), st('glassBackdropHint'), { values: ['grove', 'dawn', 'tide', 'wallpaper'], words: 'liquid glass backdrop background wallpaper scene tausta taustakuva' }),
    S('motionMode', 'appearance', 'enum', 'default', ui('motionMode'), ui('motionModeDesc'), { values: ['snappy', 'default', 'smooth', 'reduced'], words: 'animation motion reduced accessibility liike animaatio' }),

    S('uiSounds', 'sound', 'bool', false, ui('settingsUiSounds'), ui('settingsUiSoundsDesc'), { words: 'sound audio click ääni' }),
    S('bootSound', 'sound', 'bool', true, ui('settingsBootSound'), ui('settingsBootSoundDesc'), { words: 'sound boot start startup ääni käynnistys' }),
    S('toursEnabled', 'sound', 'bool', true, ['tour', 'toursOn'], ['tour', 'toursOnSub'], { track: false, reset: false, words: 'tour guide help tutorial opastus kierros' }),

    S('silentModeEnabled', 'gaming', 'bool', false, ui('settingsSilentMode'), st('d_silentMode'), { machine: true, words: 'silent notifications focus quiet hiljainen ilmoitukset' }),
    S('lowResourceMode', 'gaming', 'bool', false, ui('settingsLowResourceMode'), ui('settingsLowResourceModeDesc'), { words: 'low resource cpu background tray kevyt resurssi' }),
    S('thermalGuardEnabled', 'gaming', 'bool', false, ui('settingsThermalGuard'), ui('settingsThermalGuardDesc'), { words: 'thermal temperature cpu heat lämpötila' }),
    S('ariaEnabled', 'gaming', 'bool', false, ui('ariaEnableLabel'), ui('ariaEnableDesc'), { premium: true, order: 30, words: 'aria assistant insights avustaja' }),
    S('ariaFpsHudEnabled', 'gaming', 'bool', false, ui('ariaFpsHud'), ui('ariaFpsHudDesc'), { premium: true, order: 31, words: 'fps hud overlay counter laskuri' }),

    S('discordRpcEnabled', 'discord', 'bool', true, ui('settingsDiscordRpc'), ui('settingsDiscordRpcDesc'), { order: 40, words: 'discord rich presence status tila' }),
    S('discordPresence.detail', 'discord', 'enum', 'full', ui('dpDetail'), ui('dpDetailDesc'), { values: ['full', 'minimal'], presence: 'detail', order: 41, words: 'discord detail privacy tarkkuus' }),
    S('discordPresence.showGame', 'discord', 'bool', true, ui('dpShowGame'), ui('dpShowGameDesc'), { presence: 'showGame', order: 42, words: 'discord game name peli' }),
    S('discordPresence.whenHidden', 'discord', 'enum', 'clear', ui('dpTray'), ui('dpTrayDesc'), { values: ['clear', 'keep'], presence: 'whenHidden', order: 43, words: 'discord tray hidden ilmaisinalue' }),
    S('discordPresence.buttons', 'discord', 'bool', true, ui('dpButtons'), ui('dpButtonsDesc'), { presence: 'buttons', order: 44, words: 'discord buttons invite download painikkeet' }),

    S('updateAutoDownload', 'about', 'bool', false, st('autoDl'), st('d_autoDl'), { order: 46, words: 'update download automatic päivitys lataus automaattinen' }),

    // Consent is never imported: it has to be given on the PC it applies to. A reset turns it off.
    S('analyticsConsent', 'privacy', 'bool', false, ui('settingsAnalytics'), ui('settingsAnalyticsDesc'), { export: false, order: 45, words: 'analytics telemetry privacy usage data analytiikka tietosuoja' }),
  ]

  const BY_KEY = Object.fromEntries(LIST.map(e => [e.key, e]))
  const api = { LIST, BY_KEY, SECTIONS, SECTION_ICONS, THEME_IDS, THEME_ALIASES, get: k => BY_KEY[k] || null }
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  else root.JylliSettingsSchema = api
})(typeof window !== 'undefined' ? window : globalThis)
