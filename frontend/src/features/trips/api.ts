import { ApiError, apiGet } from '../../lib/api/client.ts'
import type { TripSummary } from './types.ts'

/**
 * Switch to true once the backend offers GET /trips (frontend/docs/trip-api-requirements.md). Until
 * then no request is made and the dashboard shows the "no trips yet" state.
 */
export const TRIPS_API_AVAILABLE = false

/** GET /api/v1/trips (planned): trips the signed-in user owns or collaborates on, soonest first. */
export async function fetchTrips(token: string, signal?: AbortSignal): Promise<TripSummary[]> {
  if (!TRIPS_API_AVAILABLE) return []
  const { data } = await apiGet('/trips', { token, signal })
  if (!Array.isArray(data)) {
    throw new ApiError('invalid-response', 'The server sent trips in an unexpected format')
  }
  // Field-by-field validation is added together with the real endpoint.
  return data as TripSummary[]
}
