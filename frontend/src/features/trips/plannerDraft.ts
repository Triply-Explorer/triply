import { MAX_TRIP_CITIES } from './types.ts'

/** A city the "Plan a new trip" form starts with (an editable, removable destination). */
export interface DraftCity {
  id: string
  name: string
}

/** City ids are destination slugs ("new-york"). */
const CITY_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,99}$/

function isDraftCity(value: unknown): value is DraftCity {
  if (typeof value !== 'object' || value === null) return false
  const { id, name } = value as Record<string, unknown>
  return (
    typeof id === 'string' &&
    CITY_ID_PATTERN.test(id) &&
    typeof name === 'string' &&
    name.trim() !== ''
  )
}

/**
 * The cities a new trip draft starts with: the destination it was opened from, then the
 * prefilled ones (e.g. Spin the World's suggestions). Invalid entries and repeats are dropped
 * and the list never exceeds what a trip can hold, so the form's own rules still apply.
 * Nothing is saved: these only fill the form.
 */
export function initialDraftCities(
  destination: DraftCity | undefined,
  cities: readonly unknown[] | undefined,
): DraftCity[] {
  const result: DraftCity[] = []
  const seen = new Set<string>()
  for (const candidate of [destination, ...(cities ?? [])]) {
    if (!isDraftCity(candidate) || seen.has(candidate.id)) continue
    seen.add(candidate.id)
    result.push({ id: candidate.id, name: candidate.name.trim() })
    if (result.length === MAX_TRIP_CITIES) break
  }
  return result
}

/** Prefilled cities read back from storage (a planner request resumed after signing in). */
export function parseDraftCities(value: unknown): DraftCity[] | undefined {
  if (!Array.isArray(value)) return undefined
  const cities = initialDraftCities(undefined, value)
  return cities.length > 0 ? cities : undefined
}
