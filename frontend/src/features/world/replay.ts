import type { PassportStamp } from '../passport/types.ts'

/**
 * Passport Replay's stops: the stamps with a first-visit date, oldest first (same day: by
 * country name), and apart from them those whose visit date is unknown. The date a stamp was
 * saved (stampedAt) is never used as a visit date. Read-only: nothing here changes a stamp.
 */
export function replayStops(stamps: readonly PassportStamp[]): {
  dated: PassportStamp[]
  undated: PassportStamp[]
} {
  const byName = (a: PassportStamp, b: PassportStamp) => a.country.localeCompare(b.country, 'en')
  const dated = stamps
    .filter((stamp) => stamp.firstVisitedOn !== null)
    .sort((a, b) => (a.firstVisitedOn ?? '').localeCompare(b.firstVisitedOn ?? '') || byName(a, b))
  const undated = stamps.filter((stamp) => stamp.firstVisitedOn === null).sort(byName)
  return { dated, undated }
}

/** How long each stop stays on screen while the replay plays. */
export const REPLAY_STEP_MS = 2000
