import { ALL_COUNTRIES, normalizeText } from '../destinations/filtering.ts'
import type { Destination } from '../destinations/types.ts'

/** The saved places matching Explore's search text and country (filtered here, in the browser). */
export function filterSaved(
  items: Destination[],
  query: string,
  countryCode: string,
): Destination[] {
  const text = normalizeText(query.trim())
  return items.filter(
    (item) =>
      (countryCode === ALL_COUNTRIES || item.countryCode === countryCode) &&
      (text === '' ||
        normalizeText(item.name).includes(text) ||
        normalizeText(item.country).includes(text)),
  )
}

/** The status line of Explore's results while the "Saved places" filter is on. */
export function savedStatus(items: Destination[] | null, shown: number): string {
  if (items === null) return ''
  if (items.length === 0) return 'No saved places yet'
  if (shown === items.length) return `${shown} saved ${shown === 1 ? 'place' : 'places'}`
  return `${shown} of ${items.length} saved places`
}
