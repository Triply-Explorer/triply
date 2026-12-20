import { ApiError, apiGet, apiSend } from '../../lib/api/client.ts'
import { isRecord } from '../../lib/api/guards.ts'
import type { Trip, TripDestination, TripDraft, TripRole } from './types.ts'

/** The backend allows at most 100 per page; a user's trips fit in one page here. */
const TRIPS_LIMIT = 100

const isString = (value: unknown): value is string => typeof value === 'string'
const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value)

export function isTripDestination(value: unknown): value is TripDestination {
  return (
    isRecord(value) &&
    isString(value.id) &&
    isString(value.cityId) &&
    isString(value.name) &&
    isString(value.country) &&
    isString(value.countryCode) &&
    isString(value.continent) &&
    isFiniteNumber(value.latitude) &&
    isFiniteNumber(value.longitude) &&
    (value.imageUrl === null || isString(value.imageUrl)) &&
    isString(value.addedAt)
  )
}

const ROLES: readonly unknown[] = ['owner', 'editor', 'viewer'] satisfies TripRole[]

/** The API sends OWNER / EDITOR / VIEWER (api-contract §7.8); the UI uses lowercase. */
function toRole(value: unknown): TripRole | undefined {
  if (typeof value !== 'string') return undefined
  const role = value.toLowerCase()
  return ROLES.includes(role) ? (role as TripRole) : undefined
}

/** Checks the shape; `role` may be missing (a backend from before shared trips: always owner). */
export function isTrip(value: unknown): value is Trip {
  return (
    isRecord(value) &&
    isString(value.id) &&
    isString(value.name) &&
    isString(value.startDate) &&
    isString(value.endDate) &&
    (value.coverImageUrl === null || isString(value.coverImageUrl)) &&
    Array.isArray(value.destinations) &&
    value.destinations.every(isTripDestination) &&
    isString(value.createdAt) &&
    isString(value.updatedAt) &&
    (value.role === undefined || toRole(value.role) !== undefined)
  )
}

/** A checked trip, with its role filled in. */
export function asTrip(data: unknown): Trip {
  if (!isTrip(data))
    throw new ApiError('invalid-response', 'The server sent a trip in an unexpected format')
  const raw: unknown = data
  const owner =
    isRecord(raw) && isRecord(raw.owner) && isString(raw.owner.displayName)
      ? { displayName: raw.owner.displayName }
      : undefined
  return { ...data, role: toRole(data.role) ?? 'owner', owner }
}

const tripPath = (tripId: string) => `/trips/${encodeURIComponent(tripId)}`

/** GET /trips: the user's trips by start date. */
export async function fetchTrips(token: string, signal?: AbortSignal): Promise<Trip[]> {
  const { data } = await apiGet('/trips', {
    token,
    signal,
    params: { page: 1, limit: TRIPS_LIMIT },
  })
  if (!Array.isArray(data) || !data.every(isTrip)) {
    throw new ApiError('invalid-response', 'The server sent trips in an unexpected format')
  }
  return data.map(asTrip)
}

/** GET /trips/:tripId */
export async function fetchTrip(
  token: string,
  tripId: string,
  signal?: AbortSignal,
): Promise<Trip> {
  return asTrip((await apiGet(tripPath(tripId), { token, signal })).data)
}

/** POST /trips with its first cities (destination slugs). */
export async function createTrip(
  token: string,
  draft: TripDraft,
  cityIds: string[],
): Promise<Trip> {
  const body = {
    name: draft.name.trim(),
    startDate: draft.startDate,
    endDate: draft.endDate,
    cityIds,
  }
  return asTrip((await apiSend('POST', '/trips', { token, body })).data)
}

/** PUT /trips/:tripId (name and dates; the cities stay). */
export async function updateTrip(token: string, tripId: string, draft: TripDraft): Promise<Trip> {
  const body = { name: draft.name.trim(), startDate: draft.startDate, endDate: draft.endDate }
  return asTrip((await apiSend('PUT', tripPath(tripId), { token, body })).data)
}

/** DELETE /trips/:tripId (204). */
export async function deleteTrip(token: string, tripId: string): Promise<void> {
  await apiSend('DELETE', tripPath(tripId), { token })
}

/** POST /trips/:tripId/destinations (201; 409 when the city is already in the trip). */
export async function addTripDestination(
  token: string,
  tripId: string,
  cityId: string,
): Promise<TripDestination> {
  const { data } = await apiSend('POST', `${tripPath(tripId)}/destinations`, {
    token,
    body: { cityId },
  })
  if (!isTripDestination(data)) {
    throw new ApiError('invalid-response', 'The server sent a destination in an unexpected format')
  }
  return data
}

/** DELETE /trips/:tripId/destinations/:linkId (204). */
export async function removeTripDestination(
  token: string,
  tripId: string,
  linkId: string,
): Promise<void> {
  await apiSend('DELETE', `${tripPath(tripId)}/destinations/${encodeURIComponent(linkId)}`, {
    token,
  })
}

/** A plain-language message for a failed trip request. */
export function describeTripError(error: ApiError): string {
  if (error.kind === 'network')
    return 'We could not reach TRIPLY. Check your connection and try again.'
  if (error.status === 401) return 'Your session has ended. Please sign in again.'
  if (error.status === 403)
    return 'Your role on this trip does not allow this. Ask the trip owner if you need it.'
  if (error.status === 404 && error.code === 'DESTINATION_NOT_FOUND')
    return 'That destination could not be found.'
  if (error.status === 404)
    return 'This trip is no longer available. It may have been deleted, or it is no longer shared with you.'
  if (error.status === 409) return 'This destination is already in the trip.'
  if (error.status === 400) return 'Some details are not valid. Please check them and try again.'
  if (error.status !== null && error.status >= 500)
    return 'The trip service is not responding right now. Please try again in a moment.'
  return 'Something went wrong with your trip. Please try again.'
}
