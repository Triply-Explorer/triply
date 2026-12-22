/** Small helpers and layout constants shared by the My World components. */

/**
 * The map's frame. On a wide screen its height follows its width (47% of the column, via the
 * container query unit of the wrapper) and is capped by the window, so a short window lowers
 * the map instead of narrowing it; the map itself fills any frame without stretching. The
 * loading placeholder uses the same frame, so nothing jumps when the map arrives.
 */
export const MAP_FRAME =
  'aspect-[4/5] rounded-[1.75rem] sm:aspect-[16/10] sm:rounded-[2rem] lg:aspect-auto lg:h-[min(47cqw,calc(100svh-7.5rem))] lg:min-h-[26rem]'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "14 Jul 2019" from a calendar date (or the date part of a timestamp). */
export function readableDate(value: string): string {
  const [year, month, day] = value.slice(0, 10).split('-')
  return `${Number(day)} ${MONTHS[Number(month) - 1] ?? ''} ${year}`
}

/** Today as YYYY-MM-DD in the user's own time zone (the latest first-visit date allowed). */
export function todayLocal(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

/** "1 country", "12 countries". */
export const plural = (n: number, one: string, many: string) =>
  `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`

/** The id of the passport's country picker, which other parts of the page can send focus to. */
export const PASSPORT_COUNTRY_FIELD_ID = 'world-passport-country'

/**
 * Moves focus to the passport's country picker and brings it into view (the blank map's
 * "Add a stamp").
 */
export function focusPassportCountryField(reducedMotion: boolean): void {
  const field = document.getElementById(PASSPORT_COUNTRY_FIELD_ID)
  if (field === null) return
  field.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'center' })
  field.focus({ preventScroll: true })
}
