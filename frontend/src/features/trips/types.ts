/** Trip data exactly as the backend Trip API returns it (api-contract §7.3). */

/** A city of a trip. `id` is the trip–city link (used to remove it); `cityId` is the destination slug. */
export interface TripDestination {
  id: string
  cityId: string
  name: string
  country: string
  countryCode: string
  continent: string
  latitude: number
  longitude: number
  imageUrl: string | null
  addedAt: string
}

/**
 * The signed-in user's role on a trip (api-contract §7.8): the owner made it; editors and
 * viewers joined with an invitation. The buttons follow it, the backend enforces it.
 */
export type TripRole = 'owner' | 'editor' | 'viewer'

export const ROLE_LABEL: Record<TripRole, string> = {
  owner: 'Owner',
  editor: 'Editor',
  viewer: 'Viewer',
}

/** What each role may do, for titles and screen readers. */
export const ROLE_HINT: Record<TripRole, string> = {
  owner: 'Created the trip: edits it, invites and removes travellers, can delete it',
  editor: 'Can change the dates and the cities',
  viewer: 'Can see the trip, not change it',
}

/** Owner and editors change the name, dates and cities. */
export const canEditTrip = (trip: Pick<Trip, 'role'>) => trip.role !== 'viewer'
/** Only the owner deletes the trip and manages its travellers and invitations. */
export const isTripOwner = (trip: Pick<Trip, 'role'>) => trip.role === 'owner'

export interface Trip {
  id: string
  name: string
  /** YYYY-MM-DD */
  startDate: string
  endDate: string
  coverImageUrl: string | null
  /** In the order they were added (the API has no reordering). */
  destinations: TripDestination[]
  createdAt: string
  updatedAt: string
  /** The signed-in user's role on this trip (the API sends it uppercase; `asTrip` lowercases it). */
  role: TripRole
  /** Who created the trip (shown on trips shared with the user). */
  owner?: { displayName: string }
}

/** Input of the trip form (create and edit). */
export interface TripDraft {
  name: string
  startDate: string
  endDate: string
}

/** Derived on the client from the dates; not stored by the backend. */
export type TripStatus = 'upcoming' | 'ongoing' | 'completed'

export const MAX_TRIP_NAME_LENGTH = 120
export const MAX_TRIP_CITIES = 50

/** Today as YYYY-MM-DD in the user's own time zone. */
export function today(): string {
  const now = new Date()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${now.getFullYear()}-${month}-${day}`
}

/** Calendar dates compare correctly as YYYY-MM-DD strings. */
export function tripStatus(trip: Pick<Trip, 'startDate' | 'endDate'>): TripStatus {
  const date = today()
  if (date < trip.startDate) return 'upcoming'
  if (date > trip.endDate) return 'completed'
  return 'ongoing'
}

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/

/** A real calendar date written as YYYY-MM-DD, years 1900-2999 (same rule as the backend). */
export function isCalendarDate(value: string): boolean {
  const match = DATE_PATTERN.exec(value)
  if (!match) return false
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])]
  if (year < 1900 || year > 2999) return false
  const date = new Date(Date.UTC(year, month - 1, day))
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  )
}

/** Field errors of a draft, empty when it can be sent. */
export function validateDraft(draft: TripDraft): Partial<Record<keyof TripDraft, string>> {
  const errors: Partial<Record<keyof TripDraft, string>> = {}
  const name = draft.name.trim()
  if (name === '') errors.name = 'Give your trip a name.'
  else if (name.length > MAX_TRIP_NAME_LENGTH)
    errors.name = `Use at most ${MAX_TRIP_NAME_LENGTH} characters.`
  // eslint-disable-next-line no-control-regex
  else if (/[\u0000-\u001f\u007f]/.test(name)) errors.name = 'Remove special characters.'
  if (!isCalendarDate(draft.startDate)) errors.startDate = 'Choose a start date.'
  if (!isCalendarDate(draft.endDate)) errors.endDate = 'Choose an end date.'
  else if (errors.startDate === undefined && draft.endDate < draft.startDate)
    errors.endDate = 'The end date must be on or after the start date.'
  return errors
}

const dateFormat = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
})

/** "3 Mar 2027 – 9 Mar 2027" */
export function formatTripDates(trip: Pick<Trip, 'startDate' | 'endDate'>): string {
  const toDate = (value: string) => {
    const [y, m, d] = value.split('-').map(Number)
    return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1)
  }
  const start = dateFormat.format(toDate(trip.startDate))
  return trip.startDate === trip.endDate
    ? start
    : `${start} – ${dateFormat.format(toDate(trip.endDate))}`
}
