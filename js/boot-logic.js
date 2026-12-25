'use strict'

// ─── Auth Lock Screen ─────────────────────────────────────────────────────────
// The screen itself is js/gate/view.js (JylliGate); this only says what happens once a session is verified.
function showLockScreen() {
  JylliGate.show({ mode: window._inited ? 'expired' : 'idle', onUnlock: isPremium => init(isPremium === true) })
}

// ─── Boot ─────────────────────────────────────────────────────────────────────
// Primary gate: main process sends 'auth-required' if token is missing/invalid.
// The renderer starts locked and only unlocks when main says ok.
let _authCleared = false
// Until a language is chosen the language screen is the front door. Main says "sign in" as soon as the window shows, which would put
// the lock over it; choosing a language verifies the session anyway (_bootAuth), so the message is safe to drop until then.
let _languageChosen = false
api.onAuthRequired(() => {
  // Always honour the main process: a session that expires or is revoked while the app is open must lock it again.
  if (_languageChosen && !document.getElementById('lock-screen')) showLockScreen()
})

// Whether the app may open: { enter, isPremium }.
async function _verifySession() {
  try {
    const authTimeout = new Promise((_, rej) => setTimeout(() => rej(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })), 6000))
    api.startupTrace?.('authVerify invoked')
    const r = await Promise.race([api.authVerify(), authTimeout])
    api.startupTrace?.(`authVerify resolved: ok=${r?.ok} reason=${r?.reason}`)
    if (r?.ok) _authCleared = true
    return { enter: !!r?.ok, isPremium: r?.isPremium === true }
  } catch (e) {
    api.startupTrace?.(`_verifySession catch: code=${e?.code} msg=${e?.message} → letting the app open`)
    // Network error or DNS timeout → proceed to app (offline tolerance), use cached tier
    // Only grant cached premium if the settings HMAC is intact (prevents tampered settings bypass)
    const cachedTier = await api.getCachedTier().catch(() => false)
    return { enter: true, isPremium: cachedTier === true }
  }
}

async function _bootAuth() {
  api.startupTrace?.('_bootAuth entered')
  const s = await _verifySession()
  if (s.enter) { api.startupTrace?.('calling init()'); init(s.isPremium) } else { api.startupTrace?.('calling showLockScreen()'); showLockScreen() }
}

// The very first screen (no language saved yet): the lock alone, asking for the language.
function showThreshold() {
  JylliGate.show({
    mode: 'threshold',
    suggest: /^fi/i.test(navigator.language || '') ? 'fi' : 'en',
    chooseLanguage: async lang => {
      _languageChosen = true
      currentLang = lang
      settings.language = lang
      document.documentElement.lang = lang
      await api.saveSettings(settings).catch(() => {})
      return _verifySession()
    },
    onUnlock: isPremium => init(isPremium === true),
  })
}

;(async () => {
  api.startupTrace?.('renderer IIFE entered')
  try {
    const s = await api.loadSettings().catch(() => ({}))
    api.startupTrace?.('loadSettings resolved')
    settings = s || {}
    api.startupTrace?.('calling initLanguage()')
    initLanguage()
    api.startupTrace?.('initLanguage done')
    if (!settings.language) {
      api.startupTrace?.('no language — showing the threshold')
      showThreshold()
      return
    }
    _languageChosen = true
    api.startupTrace?.(`language="${settings.language}" — calling _bootAuth()`)
    await _bootAuth()
  } catch (e) {
    api.startupTrace?.(`IIFE CRASHED: ${e?.message} @ ${e?.stack?.split('\n')[1]?.trim()}`)
    try { init() } catch {}
  }
})()
