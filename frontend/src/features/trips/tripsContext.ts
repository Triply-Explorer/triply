import { createContext, useContext } from 'react'
import type { ApiError } from '../../lib/api/client.ts'
import type { NewTrip } from './api.ts'
import type { TripSummary } from './types.ts'

export interface TripsContextValue {
  /** null: not loaded (signed out, or still loading). */
  items: TripSummary[] | null
  isLoading: boolean
  error: ApiError | null
  retry: () => void
  /** Creates a trip and reloads the list. Signed out: opens the sign-in dialog. */
  create: (trip: NewTrip) => Promise<TripSummary | null>
  /** Adds a destination to a trip and reloads the list (409: it is already there). */
  addCity: (tripId: string, cityId: string) => Promise<void>
}

export const TripsContext = createContext<TripsContextValue | null>(null)

export function useTrips(): TripsContextValue {
  const value = useContext(TripsContext)
  if (value === null) throw new Error('useTrips must be used inside <TripsProvider>')
  return value
}
