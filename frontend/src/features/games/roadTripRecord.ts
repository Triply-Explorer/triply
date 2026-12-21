import type { RoundResult } from './roadTripEngine.ts'

/**
 * What Pit Stop remembers of Road Trip, in this browser only (like the best score before):
 * rounds played, the best score and the most countries crossed in one round. My World turns
 * it into badges. Nothing is sent to the server or written to the real passport.
 */
export interface RoadTripRecord {
  rounds: number
  best: number
  mostCountries: number
}

const RECORD_KEY = 'triply.roadTrip.record'
/** The best score of earlier versions, kept so nobody loses it. */
const OLD_BEST_KEY = 'triply.roadTrip.best'
const EMPTY: RoadTripRecord = { rounds: 0, best: 0, mostCountries: 0 }

const count = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0

export function readRoadTripRecord(): RoadTripRecord {
  try {
    const raw: unknown = JSON.parse(window.localStorage.getItem(RECORD_KEY) ?? 'null')
    const saved =
      typeof raw === 'object' && raw !== null
        ? {
            rounds: count((raw as Record<string, unknown>).rounds),
            best: count((raw as Record<string, unknown>).best),
            mostCountries: count((raw as Record<string, unknown>).mostCountries),
          }
        : EMPTY
    const oldBest = count(Number(window.localStorage.getItem(OLD_BEST_KEY)))
    return { ...saved, best: Math.max(saved.best, oldBest) }
  } catch {
    return EMPTY
  }
}

/** Adds a finished round; returns the record before it (to tell a new best score). */
export function saveRoadTripRound(round: RoundResult): RoadTripRecord {
  const before = readRoadTripRecord()
  const next: RoadTripRecord = {
    rounds: before.rounds + 1,
    best: Math.max(before.best, round.score),
    mostCountries: Math.max(before.mostCountries, round.countries.length),
  }
  try {
    window.localStorage.setItem(RECORD_KEY, JSON.stringify(next))
    window.localStorage.setItem(OLD_BEST_KEY, String(next.best))
  } catch {
    // Private mode or storage full: the record lasts for this visit only.
  }
  return before
}
