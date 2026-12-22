/**
 * What Pit Stop remembers of "Where am I?", in this browser only: games played, the best
 * game's score and the closest guess. My World turns it into badges. Nothing is sent to the
 * server or written to the real passport.
 */
export interface GuessRecord {
  games: number
  best: number
  /** Kilometres; null before the first guess. */
  closestKm: number | null
}

const RECORD_KEY = 'triply.whereAmI.record'
const EMPTY: GuessRecord = { games: 0, best: 0, closestKm: null }

const whole = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0

export function readGuessRecord(): GuessRecord {
  try {
    const raw: unknown = JSON.parse(window.localStorage.getItem(RECORD_KEY) ?? 'null')
    if (typeof raw !== 'object' || raw === null) return EMPTY
    const record = raw as Record<string, unknown>
    const closest = record.closestKm
    return {
      games: whole(record.games),
      best: whole(record.best),
      closestKm:
        typeof closest === 'number' && Number.isFinite(closest) && closest >= 0 ? closest : null,
    }
  } catch {
    return EMPTY
  }
}

/** Adds a finished game; returns the record before it (to tell a new best). */
export function saveGuessGame(score: number, closestKm: number): GuessRecord {
  const before = readGuessRecord()
  const next: GuessRecord = {
    games: before.games + 1,
    best: Math.max(before.best, score),
    closestKm: before.closestKm === null ? closestKm : Math.min(before.closestKm, closestKm),
  }
  try {
    window.localStorage.setItem(RECORD_KEY, JSON.stringify(next))
  } catch {
    // Private mode or storage full: the record lasts for this visit only.
  }
  return before
}
