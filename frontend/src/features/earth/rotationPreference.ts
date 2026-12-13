/**
 * Remembers one thing only: that the user switched the automatic rotation off. Nothing
 * personal is stored, and nothing at all while the rotation stays on (the default).
 */
const STORAGE_KEY = 'triply.earth.autoRotation'
const PAUSED = 'paused'

export function isRotationPausedByUser(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === PAUSED
  } catch {
    return false // storage blocked (private mode, policy): behave like the default
  }
}

export function rememberRotationPaused(paused: boolean): void {
  try {
    if (paused) window.localStorage.setItem(STORAGE_KEY, PAUSED)
    else window.localStorage.removeItem(STORAGE_KEY)
  } catch {
    // Not remembered across visits, but the choice still applies to this visit.
  }
}
