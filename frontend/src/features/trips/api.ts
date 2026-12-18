import { ApiError, apiGet, apiSend } from '../../lib/api/client.ts'
import { isRecord } from '../../lib/api/guards.ts'
import type { TripCity, TripSummary } from './types.ts'

/**
 * The backend offers the trip API (backend/docs/api-contract.md §7.3): the user's own and shared
 * trips (with their role) and an ordered list of destinations. Its JSON is turned into the TripSummary shape the UI already
 * uses (`name` → `title`, `destinations` → `cities`), so the rest of the app does not change.
 */
export const TRIPS_API_AVAILABLE = true

/** The backend allows at most 100 trips per page; one page holds a user's trips here. */
const TRIPS_LIMIT = 100
const DATE = /^\d{4}-\d{2}-\d{2}$/

function invalid(): ApiError {
  return new ApiError('invalid-response', 'The server sent trips in an unexpected format')
}

function toTripCity(value: unknown, position: number): TripCity {
  if (
    !isRecord(value) ||
    typeof value.id !== 'string' ||
    typeof value.cityId !== 'string' ||
    typeof value.name !== 'string' ||
    typeof value.country !== 'string' ||
    typeof value.countryCode !== 'string' ||
    typeof value.latitude !== 'number' ||
    typeof value.longitude !== 'number'
  ) {
    throw invalid()
  }
  return {
    id: value.id,
    destinationId: value.cityId,
    name: value.name,
    country: value.country,
    countryCode: value.countryCode,
    latitude: value.latitude,
    longitude: value.longitude,
    position,
    arrivalDate: null,
    departureDate: null,
  }
}

/** One trip of the API (§7.3 `Trip`) as a TripSummary. */
export function toTripSummary(value: unknown): TripSummary {
  if (
    !isRecord(value) ||
    typeof value.id !== 'string' ||
    typeof value.name !== 'string' ||
    typeof value.startDate !== 'string' ||
    !DATE.test(value.startDate) ||
    typeof value.endDate !== 'string' ||
    !DATE.test(value.endDate) ||
    !Array.isArray(value.destinations) ||
    typeof value.createdAt !== 'string' ||
    typeof value.updatedAt !== 'string'
  ) {
    throw invalid()
  }
  const role = value.role === 'EDITOR' || value.role === 'VIEWER' ? value.role : 'OWNER'
  const ownerName =
    isRecord(value.owner) && typeof value.owner.displayName === 'string'
      ? value.owner.displayName
      : ''
  return {
    id: value.id,
    title: value.name,
    description: null,
    startDate: value.startDate,
    endDate: value.endDate,
    role,
    ownerName,
    cities: value.destinations.map(toTripCity),
    memberCount: 0,
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
  }
}

/** GET /trips: the signed-in user's own and shared trips, by start date (oldest first). */
export async function fetchTrips(token: string, signal?: AbortSignal): Promise<TripSummary[]> {
  const { data } = await apiGet('/trips', {
    token,
    signal,
    params: { page: 1, limit: TRIPS_LIMIT },
  })
  if (!Array.isArray(data)) throw invalid()
  return data.map(toTripSummary)
}

export interface NewTrip {
  name: string
  startDate: string
  endDate: string
  /** Destination slugs, in route order. */
  cityIds: string[]
}

/** POST /trips: creates the trip with its first destinations in one request. */
export async function createTrip(token: string, trip: NewTrip): Promise<TripSummary> {
  const { data } = await apiSend('POST', '/trips', { token, body: trip })
  return toTripSummary(data)
}

/** POST /trips/:tripId/destinations: adds a destination at the end of the route. */
export async function addTripCity(token: string, tripId: string, cityId: string): Promise<void> {
  await apiSend('POST', `/trips/${encodeURIComponent(tripId)}/destinations`, {
    token,
    body: { cityId },
  })
}
