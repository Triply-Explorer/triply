/**
 * Trip data as the frontend expects it from the planned Trip API (not available yet; see
 * frontend/docs/trip-api-requirements.md). The shapes follow the backend's planned tables
 * (`trips`, `trip_cities`) in camelCase. Nothing in the app invents trips: until the API
 * exists, the dashboard shows an empty state.
 */

/** The signed-in user's relation to a trip (owner from `trips.owner_id`, others from `trip_members`). */
export type TripRole = 'OWNER' | 'EDITOR' | 'VIEWER'

/** Derived on the client from the dates (see `tripStatus`); not stored by the backend. */
export type TripStatus = 'planning' | 'upcoming' | 'ongoing' | 'completed'

/** One city of a trip's ordered route (`trip_cities`). The same city may appear twice. */
export interface TripCity {
  /** `trip_cities.id` (UUID). */
  id: string
  /** Destination slug, e.g. "budapest" (GET /destinations/:slug). */
  destinationId: string
  name: string
  country: string
  countryCode: string
  latitude: number
  longitude: number
  /** 0-based order in the route. */
  position: number
  /** YYYY-MM-DD, or null when not decided yet. */
  arrivalDate: string | null
  departureDate: string | null
}

/** An item of GET /trips: enough for the dashboard card and the globe route. */
export interface TripSummary {
  id: string
  title: string
  description: string | null
  /** Both null (undecided) or both set, YYYY-MM-DD. */
  startDate: string | null
  endDate: string | null
  role: TripRole
  /** Display name of the owner (the user themselves for their own trips). */
  ownerName: string
  cities: TripCity[]
  /** Number of collaborators besides the owner. */
  memberCount: number
  createdAt: string
  updatedAt: string
}

/** Today as YYYY-MM-DD in the user's own time zone. */
function today(): string {
  const now = new Date()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${now.getFullYear()}-${month}-${day}`
}

/** Calendar dates compare correctly as YYYY-MM-DD strings. */
export function tripStatus(trip: Pick<TripSummary, 'startDate' | 'endDate'>): TripStatus {
  if (trip.startDate === null || trip.endDate === null) return 'planning'
  const date = today()
  if (date < trip.startDate) return 'upcoming'
  if (date > trip.endDate) return 'completed'
  return 'ongoing'
}
