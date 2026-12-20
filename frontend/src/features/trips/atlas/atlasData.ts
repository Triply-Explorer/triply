import { type Trip, tripStatus } from '../types.ts'

/**
 * What the atlas shows, derived only from the user's own trips (the Trip API): each city a
 * trip includes, at its real coordinates; each country those cities are in; each trip with
 * two or more cities as a route in the trip's order. A city or country counts as visited
 * only through a trip that has begun (ongoing or completed); otherwise it is planned.
 */

export interface AtlasCity {
  key: string
  name: string
  country: string
  countryCode: string
  latitude: number
  longitude: number
  visited: boolean
  trips: Trip[]
}

export interface AtlasCountryEntry {
  code: string
  name: string
  visited: boolean
  cities: AtlasCity[]
  tripIds: string[]
}

export interface AtlasRouteEntry {
  id: string
  visited: boolean
  /** City slugs in the trip's order (the route's stops). */
  cities: string[]
  stops: { latitude: number; longitude: number }[]
}

export interface AtlasData {
  cities: AtlasCity[]
  countries: AtlasCountryEntry[]
  routes: AtlasRouteEntry[]
}

function hasCoordinates(city: { latitude: number; longitude: number }): boolean {
  return (
    Number.isFinite(city.latitude) &&
    Number.isFinite(city.longitude) &&
    Math.abs(city.latitude) <= 90 &&
    Math.abs(city.longitude) <= 180
  )
}

export function tripHasBegun(trip: Trip): boolean {
  return tripStatus(trip) !== 'upcoming'
}

/** `trips` in the page's order: the first trip's first country is shown first. */
export function buildAtlasData(trips: Trip[]): AtlasData {
  const cities = new Map<string, AtlasCity>()
  const countries = new Map<string, AtlasCountryEntry>()
  const routes: AtlasRouteEntry[] = []

  for (const trip of trips) {
    const begun = tripHasBegun(trip)
    const stops = trip.destinations.filter(hasCoordinates)
    for (const stop of stops) {
      let city = cities.get(stop.cityId)
      if (city === undefined) {
        city = {
          key: stop.cityId,
          name: stop.name,
          country: stop.country,
          countryCode: stop.countryCode.toUpperCase(),
          latitude: stop.latitude,
          longitude: stop.longitude,
          visited: false,
          trips: [],
        }
        cities.set(stop.cityId, city)
      }
      city.visited ||= begun
      if (!city.trips.includes(trip)) city.trips.push(trip)

      let country = countries.get(city.countryCode)
      if (country === undefined) {
        country = {
          code: city.countryCode,
          name: city.country,
          visited: false,
          cities: [],
          tripIds: [],
        }
        countries.set(city.countryCode, country)
      }
      country.visited ||= begun
      if (!country.cities.includes(city)) country.cities.push(city)
      if (!country.tripIds.includes(trip.id)) country.tripIds.push(trip.id)
    }
    // A route only where there are two real, different, ordered points.
    const distinct = stops.filter(
      (stop, index) => index === 0 || stops[index - 1]?.cityId !== stop.cityId,
    )
    if (distinct.length >= 2) {
      routes.push({
        id: trip.id,
        visited: begun,
        cities: distinct.map((stop) => stop.cityId),
        stops: distinct.map((stop) => ({ latitude: stop.latitude, longitude: stop.longitude })),
      })
    }
  }

  return { cities: [...cities.values()], countries: [...countries.values()], routes }
}
