import { hasCoordinates, type LatLon, straightLineMeters } from '../destinations/distance.ts'
import type { TripPlan, TripStop } from '../trips/planApi.ts'
import type { DraftStop, TripItinerary } from './aiApi.ts'

/**
 * The AI itinerary as the screen shows it: days split into morning, afternoon and evening, the
 * city of each day, and plain guidance on getting around judged only from straight-line
 * distances. Nothing here is a fact about a place (no opening hours, prices, timetables or
 * travel times). The rules match the PDF's (backend/src/services/itineraryInsights.ts).
 */

export type PartOfDay = 'morning' | 'afternoon' | 'evening' | 'anytime'

export const PART_OF_DAY_LABEL: Record<PartOfDay, string> = {
  morning: 'Morning',
  afternoon: 'Afternoon',
  evening: 'Evening',
  anytime: 'Any time',
}

/** Before 12:00 morning, 12:00–16:59 afternoon, from 17:00 evening; no time: any time. */
export function partOfDay(startTime: string | null): PartOfDay {
  const match = startTime === null ? null : /^(\d{2}):(\d{2})$/.exec(startTime)
  if (match === null) return 'anytime'
  const hour = Number(match[1])
  if (hour < 12) return 'morning'
  if (hour < 17) return 'afternoon'
  return 'evening'
}

/** The day's stops in sections, in visiting order (the traveller's order is never changed). */
export function daySections<T extends { startTime: string | null }>(
  stops: T[],
): { part: PartOfDay; stops: T[] }[] {
  const sections: { part: PartOfDay; stops: T[] }[] = []
  for (const stop of stops) {
    const part = partOfDay(stop.startTime)
    const last = sections.at(-1)
    if (last !== undefined && last.part === part) last.stops.push(stop)
    else sections.push({ part, stops: [stop] })
  }
  return sections
}

export type TravelMode = 'walk' | 'mixed' | 'transit'

/** A distance-based suggestion for a day's straight-line route (km), or null without one. */
export function travelHint(
  straightLineKm: number | null,
): { mode: TravelMode; text: string } | null {
  if (straightLineKm === null) return null
  if (straightLineKm <= 3) {
    return {
      mode: 'walk',
      text: 'Stops are close together: most of the day can likely be done on foot.',
    }
  }
  if (straightLineKm <= 10) {
    return {
      mode: 'mixed',
      text: 'Walk between nearby stops and use local public transport or a taxi for the longer hops.',
    }
  }
  return {
    mode: 'transit',
    text: 'Stops are spread out: plan on public transport, a taxi or a car, and check routes locally.',
  }
}

/** Guidance for moving to another city (straight-line km). */
export function transferHint(straightLineKm: number): string {
  if (straightLineKm <= 60)
    return 'A short regional hop: a bus, a train or a car are all worth checking.'
  if (straightLineKm <= 700) return 'Check trains, coaches and driving times before you book.'
  return 'A long transfer: compare flights with overnight trains or coaches.'
}

const round1 = (value: number) => Math.round(value * 10) / 10

type Point = { latitude: number | null; longitude: number | null }
const located = (point: Point): point is LatLon =>
  hasCoordinates({ latitude: point.latitude ?? undefined, longitude: point.longitude ?? undefined })

/** Straight-line km along located stops in order; null with fewer than two located stops. */
export function routeKm(stops: Point[]): number | null {
  const points = stops.filter(located)
  if (points.length < 2) return null
  let metres = 0
  for (let i = 1; i < points.length; i++) metres += straightLineMeters(points[i - 1], points[i])
  return round1(metres / 1000)
}

/** Saved AI stops end their note with this credit line (backend stopNoteOf). */
export const AI_CREDIT_PREFIX = 'Suggested by Triply AI'

/** A saved note as its text and its data credit (the last line, when Triply AI wrote it). */
export function splitStopNote(note: string | null): { text: string | null; credit: string | null } {
  if (note === null || note.trim() === '') return { text: null, credit: null }
  const lines = note.split('\n')
  const last = lines.at(-1)?.trim() ?? ''
  if (!last.startsWith(AI_CREDIT_PREFIX)) return { text: note.trim(), credit: null }
  const text = lines.slice(0, -1).join('\n').trim()
  return { text: text === '' ? null : text, credit: last }
}

/** An OpenStreetMap link for a located stop (the same data the stop came from). */
export function mapLink(point: Point): string | null {
  if (!located(point)) return null
  const lat = point.latitude.toFixed(5)
  const lon = point.longitude.toFixed(5)
  return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=17/${lat}/${lon}`
}

export interface ItineraryStopView {
  key: string
  name: string
  startTime: string | null
  address: string | null
  /** The suggestion and the source's own description. */
  note: string | null
  /** "Suggested by Triply AI · Place data © OpenStreetMap contributors", or null. */
  credit: string | null
  isFood: boolean
  mapUrl: string | null
}

export interface ItineraryDayView {
  dayNumber: number
  date: string
  city: string | null
  theme: string | null
  sections: { part: PartOfDay; label: string; stops: ItineraryStopView[] }[]
  stopCount: number
  /** Straight-line km along the day's located stops. */
  km: number | null
  hint: { mode: TravelMode; text: string } | null
  transfer: { from: string; to: string; km: number; text: string } | null
}

export interface ItineraryViewModel {
  days: ItineraryDayView[]
  cities: string[]
  stopCount: number
  /** Stops that Triply AI suggested (saved notes carry its credit line). */
  aiStopCount: number
}

function dayView(
  base: Pick<ItineraryDayView, 'dayNumber' | 'date' | 'city' | 'theme' | 'transfer'>,
  stops: ItineraryStopView[],
  km: number | null,
): ItineraryDayView {
  return {
    ...base,
    sections: daySections(stops).map((section) => ({
      part: section.part,
      label: PART_OF_DAY_LABEL[section.part],
      stops: section.stops,
    })),
    stopCount: stops.length,
    km,
    hint: travelHint(km),
  }
}

/** The city most of a day's stops belong to (the only city for a one-city trip). */
function dayCity(stops: TripStop[], plan: TripPlan) {
  const counts = new Map<string, number>()
  for (const stop of stops) {
    if (stop.destinationId !== null)
      counts.set(stop.destinationId, (counts.get(stop.destinationId) ?? 0) + 1)
  }
  let best: string | null = null
  for (const [id, count] of counts) if (best === null || count > (counts.get(best) ?? 0)) best = id
  const found = plan.destinations.find((city) => city.id === best)
  if (found !== undefined) return found
  return plan.destinations.length === 1 ? plan.destinations[0] : null
}

/** The saved trip's days. */
export function planItinerary(plan: TripPlan): ItineraryViewModel {
  let previous: TripPlan['destinations'][number] | null = null
  let aiStopCount = 0
  const days = plan.days.map((day) => {
    const city = day.stops.length > 0 ? dayCity(day.stops, plan) : null
    let transfer: ItineraryDayView['transfer'] = null
    if (city !== null && previous !== null && city.id !== previous.id) {
      const km = round1(straightLineMeters(previous, city) / 1000)
      transfer = { from: previous.name, to: city.name, km, text: transferHint(km) }
    }
    if (city !== null) previous = city
    const stops = day.stops.map((stop) => {
      const { text, credit } = splitStopNote(stop.note)
      if (credit !== null) aiStopCount += 1
      return {
        key: stop.id,
        name: stop.name,
        startTime: stop.startTime,
        address: stop.address,
        note: text,
        credit,
        isFood: credit?.includes('food catalog') ?? false,
        mapUrl: mapLink(stop),
      }
    })
    return dayView(
      { dayNumber: day.dayNumber, date: day.date, city: city?.name ?? null, theme: null, transfer },
      stops,
      routeKm(day.stops),
    )
  })
  return {
    days,
    cities: plan.destinations.map((city) => city.name),
    stopCount: days.reduce((sum, day) => sum + day.stopCount, 0),
    aiStopCount,
  }
}

function draftStopView(stop: DraftStop, dayNumber: number, index: number) {
  const note = [stop.aiNote, stop.description ?? '']
    .filter((part) => part.trim() !== '')
    .join('\n\n')
  return {
    key: `${dayNumber}-${index}-${stop.ref}`,
    name: stop.name,
    startTime: stop.startTime,
    address: stop.address,
    note: note === '' ? null : note,
    credit: `${AI_CREDIT_PREFIX} · ${stop.attribution}`,
    isFood: stop.category === 'local-food',
    mapUrl: mapLink(stop),
  }
}

/** A generated plan, before it is saved. */
export function draftItineraryView(itinerary: TripItinerary): ItineraryViewModel {
  const { draft } = itinerary
  const nameOf = new Map(draft.cities.map((city) => [city.slug, city.name]))
  const days = draft.days.map((day) =>
    dayView(
      {
        dayNumber: day.dayNumber,
        date: day.date,
        city: nameOf.get(day.citySlug) ?? null,
        theme: day.theme.trim() === '' ? null : day.theme,
        transfer:
          day.transfer === null
            ? null
            : {
                from: nameOf.get(day.transfer.from) ?? day.transfer.from,
                to: nameOf.get(day.transfer.to) ?? day.transfer.to,
                km: day.transfer.straightLineKm,
                text: transferHint(day.transfer.straightLineKm),
              },
      },
      day.stops.map((stop, index) => draftStopView(stop, day.dayNumber, index)),
      day.straightLineKm,
    ),
  )
  const stopCount = days.reduce((sum, day) => sum + day.stopCount, 0)
  return { days, cities: draft.cities.map((city) => city.name), stopCount, aiStopCount: stopCount }
}
