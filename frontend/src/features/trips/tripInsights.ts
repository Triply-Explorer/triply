import { formatDistance, straightLineMeters } from '../destinations/distance.ts'
import {
  type Trip,
  type TripDestination,
  type TripStatus,
  formatTripDates,
  today,
  tripStatus,
} from './types.ts'

/**
 * Figures derived on the client from a trip as the Trip API returns it (name, dates, cities
 * in the order they were added). Nothing here is stored or invented: every number comes
 * from the trip's own dates and the cities' coordinates.
 */

const DAY_MS = 86_400_000

/** A YYYY-MM-DD date at local midnight. */
export function parseDay(value: string): Date {
  const [y, m, d] = value.split('-').map(Number)
  return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1)
}

/** Whole calendar days from `a` to `b` (DST-safe). */
function daysBetween(a: string, b: string): number {
  const from = parseDay(a)
  const to = parseDay(b)
  return Math.round(
    (Date.UTC(to.getFullYear(), to.getMonth(), to.getDate()) -
      Date.UTC(from.getFullYear(), from.getMonth(), from.getDate())) /
      DAY_MS,
  )
}

/** Days of the trip, both ends included: a one-day trip is 1. */
export function tripDays(trip: Pick<Trip, 'startDate' | 'endDate'>): number {
  return Math.max(1, daysBetween(trip.startDate, trip.endDate) + 1)
}

export const STATUS_LABEL: Record<TripStatus, string> = {
  upcoming: 'Upcoming',
  ongoing: 'Ongoing',
  completed: 'Completed',
}

/** "Starts in 12 days", "Day 3 of 7", "Ended 2 weeks ago". */
export function tripCountdown(trip: Pick<Trip, 'startDate' | 'endDate'>): string {
  const status = tripStatus(trip)
  const now = today()
  if (status === 'upcoming') {
    const days = daysBetween(now, trip.startDate)
    return days === 1 ? 'Starts tomorrow' : `Starts in ${days} days`
  }
  if (status === 'ongoing')
    return `Day ${daysBetween(trip.startDate, now) + 1} of ${tripDays(trip)}`
  const ago = daysBetween(trip.endDate, now)
  if (ago === 1) return 'Ended yesterday'
  if (ago < 14) return `Ended ${ago} days ago`
  if (ago < 60) return `Ended ${Math.round(ago / 7)} weeks ago`
  return `Ended ${Math.round(ago / 30)} months ago`
}

/** Every date of the trip, for the itinerary. */
export function tripDates(trip: Pick<Trip, 'startDate' | 'endDate'>): Date[] {
  const start = parseDay(trip.startDate)
  return Array.from({ length: tripDays(trip) }, (_, index) => {
    const date = new Date(start)
    date.setDate(start.getDate() + index)
    return date
  })
}

export interface TripLeg {
  from: TripDestination
  to: TripDestination
  meters: number
}

/** Consecutive stops in route order, with the straight-line distance of each leg. */
export function tripLegs(trip: Pick<Trip, 'destinations'>): TripLeg[] {
  return trip.destinations.slice(1).flatMap((to, index): TripLeg[] => {
    const from = trip.destinations[index]
    return from === undefined ? [] : [{ from, to, meters: straightLineMeters(from, to) }]
  })
}

export interface TripReport {
  days: number
  nights: number
  cities: number
  countries: { code: string; name: string }[]
  continents: string[]
  totalMeters: number
  longestLeg: TripLeg | null
  /** Average days per city, null without cities. */
  daysPerCity: number | null
}

export function tripReport(trip: Trip): TripReport {
  const days = tripDays(trip)
  const countries = new Map<string, string>()
  const continents = new Set<string>()
  for (const city of trip.destinations) {
    countries.set(city.countryCode, city.country)
    continents.add(city.continent)
  }
  const legs = tripLegs(trip)
  const longestLeg = legs.reduce<TripLeg | null>(
    (longest, leg) => (longest === null || leg.meters > longest.meters ? leg : longest),
    null,
  )
  return {
    days,
    nights: days - 1,
    cities: trip.destinations.length,
    countries: [...countries].map(([code, name]) => ({ code, name })),
    continents: [...continents],
    totalMeters: legs.reduce((sum, leg) => sum + leg.meters, 0),
    longestLeg,
    daysPerCity: trip.destinations.length === 0 ? null : days / trip.destinations.length,
  }
}

/** "Istanbul, Türkiye" or "Rome, Italy +2 more". */
export function tripPlaceLine(trip: Pick<Trip, 'destinations'>): string {
  const first = trip.destinations[0]
  if (first === undefined) return 'No cities yet'
  const rest = trip.destinations.length - 1
  return `${first.name}, ${first.country}${rest > 0 ? ` +${rest} more` : ''}`
}

/** A plain-text summary for sharing (no link: a trip can only be opened by its owner). */
export function tripSummary(trip: Trip): string {
  const lines = [
    `${trip.name} · ${formatTripDates(trip)} (${tripDays(trip)} days)`,
    trip.destinations.length > 0
      ? `Route: ${trip.destinations.map((city) => city.name).join(' → ')}`
      : null,
  ]
  const report = tripReport(trip)
  if (report.totalMeters > 0)
    lines.push(`About ${formatDistance(report.totalMeters)} between stops`)
  lines.push('Planned with TRIPLY')
  return lines.filter((line): line is string => line !== null).join('\n')
}

/**
 * Shares the trip summary with the system share sheet, or copies it. Returns what happened,
 * so the button can say so.
 */
export async function shareTrip(trip: Trip): Promise<'shared' | 'copied' | 'failed'> {
  const text = tripSummary(trip)
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({ title: trip.name, text })
      return 'shared'
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return 'failed'
    }
  }
  try {
    await navigator.clipboard.writeText(text)
    return 'copied'
  } catch {
    return 'failed'
  }
}

/** A Google Flights search for one leg (an outside service; nothing is booked here). */
export function flightSearchUrl(from: string | null, to: string | null, date?: string): string {
  const route =
    from === null
      ? `Flights to ${to ?? ''}`
      : to === null
        ? `Flights from ${from}`
        : `Flights from ${from} to ${to}`
  const query = date === undefined ? route : `${route} on ${date}`
  return `https://www.google.com/travel/flights?q=${encodeURIComponent(query)}`
}

const weekday = new Intl.DateTimeFormat('en-GB', { weekday: 'long' })
const dayMonth = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long' })
export const formatWeekday = (date: Date) => weekday.format(date)
export const formatDayMonth = (date: Date) => dayMonth.format(date)

/** YYYY-MM-DD of a local date. */
export function isoDay(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

/**
 * The trip My Trips opens with: the one on the road now, otherwise the next to start.
 * Null when every trip is over (the journal below still lists them).
 */
export function pickNextTrip(trips: readonly Trip[]): Trip | null {
  const ongoing = trips.find((trip) => tripStatus(trip) === 'ongoing')
  if (ongoing !== undefined) return ongoing
  const upcoming = trips
    .filter((trip) => tripStatus(trip) === 'upcoming')
    .sort((a, b) => a.startDate.localeCompare(b.startDate))
  return upcoming[0] ?? null
}
