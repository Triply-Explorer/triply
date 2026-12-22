import { useMemo } from 'react'
import type { PassportStamp } from '../passport/types.ts'
import { type Trip, tripStatus } from '../trips/types.ts'
import { readableDate } from './format.ts'
import type { MapCity, MapRoute } from './WorldMap.tsx'

/**
 * What My World draws, derived from the passport's stamps and the user's trips: the completed
 * trips (newest first), their cities, their routes and the line shown for each stamped country.
 * Only completed trips count; nothing here is guessed.
 */
export function useWorldData(stamps: PassportStamp[] | null, trips: Trip[] | null) {
  const completed = useMemo(
    () =>
      (trips ?? [])
        .filter((trip) => tripStatus(trip) === 'completed')
        .sort((a, b) => b.endDate.localeCompare(a.endDate)),
    [trips],
  )

  const cities = useMemo<MapCity[]>(() => {
    const byId = new Map<string, MapCity>()
    for (const trip of completed) {
      for (const stop of trip.destinations) {
        const city = byId.get(stop.cityId)
        if (city === undefined) {
          byId.set(stop.cityId, {
            id: stop.cityId,
            name: stop.name,
            country: stop.country,
            countryCode: stop.countryCode,
            latitude: stop.latitude,
            longitude: stop.longitude,
            trips: [trip.name],
            tripIds: [trip.id],
          })
        } else if (!city.tripIds.includes(trip.id)) {
          city.tripIds.push(trip.id)
          if (!city.trips.includes(trip.name)) city.trips.push(trip.name)
        }
      }
    }
    return [...byId.values()]
  }, [completed])

  // Your travel footprint: the way of each completed trip through its own cities.
  const routes = useMemo<MapRoute[]>(
    () =>
      completed
        .filter((trip) => new Set(trip.destinations.map((stop) => stop.cityId)).size > 1)
        .map((trip) => ({
          id: trip.id,
          trip: trip.name,
          stops: trip.destinations.map((stop) => ({
            cityId: stop.cityId,
            latitude: stop.latitude,
            longitude: stop.longitude,
          })),
        })),
    [completed],
  )

  const stampedLines = useMemo(
    () =>
      new Map(
        (stamps ?? []).map((stamp) => [
          stamp.countryCode,
          stamp.firstVisitedOn === null
            ? 'In your passport'
            : `First visited ${readableDate(stamp.firstVisitedOn)}`,
        ]),
      ),
    [stamps],
  )

  // The years with a completed trip (the year each one ended), newest first.
  const years = useMemo(
    () => [...new Set(completed.map((trip) => trip.endDate.slice(0, 4)))],
    [completed],
  )

  return { completed, cities, routes, stampedLines, years }
}
