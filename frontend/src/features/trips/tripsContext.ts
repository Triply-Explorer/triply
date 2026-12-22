import { createContext, useContext } from 'react'
import type { ApiError } from '../../lib/api/client.ts'
import type { Destination } from '../destinations/types.ts'
import type { Trip, TripDestination, TripDraft } from './types.ts'

/** What the trip dialog shows: a new trip (optionally with a first city) or one trip. */
export type PlannerRequest =
  | {
      kind: 'create'
      destination?: Pick<Destination, 'id' | 'name'>
      /** Planning a whole country: the name is prefilled and its cities are suggested. */
      country?: { code: string; name: string }
      /**
       * Cities the draft starts with (e.g. Spin the World's suggestions): editable and
       * removable in the form; nothing is saved until the user creates the trip.
       */
      cities?: Pick<Destination, 'id' | 'name'>[]
    }
  | { kind: 'view'; tripId: string }

export interface TripsContextValue {
  /** null while unknown (signed out, loading, or failed). */
  items: Trip[] | null
  isLoading: boolean
  error: ApiError | null
  retry: () => void
  create: (draft: TripDraft, cityIds: string[]) => Promise<Trip>
  update: (tripId: string, draft: TripDraft) => Promise<Trip>
  remove: (tripId: string) => Promise<void>
  addCity: (tripId: string, cityId: string) => Promise<TripDestination>
  removeCity: (tripId: string, linkId: string) => Promise<void>
  /** Re-reads one trip from the server (and updates the list). */
  refresh: (tripId: string, signal?: AbortSignal) => Promise<Trip>
  /** Puts a trip the server just returned into the list (e.g. after accepting an invitation). */
  adopt: (trip: Trip) => void
  /** Drops a trip the user no longer travels on (left it, or was removed). */
  forget: (tripId: string) => void
  /** Opens the trip dialog; when signed out, asks to sign in first and opens it afterwards. */
  openPlanner: (request: PlannerRequest) => void
  /** After a successful create / save: closes the dialog, shows a toast, highlights the trip. */
  completeSave: (trip: Trip, verb: 'created' | 'saved') => void
  /** The trip just saved (highlighted on the dashboard for a few seconds). */
  highlightId: string | null
  /** The page registers how to open Dashboard > My trips; returns an unregister function. */
  registerNavigator: (navigate: () => void) => () => void
}

export const TripsContext = createContext<TripsContextValue | null>(null)

export function useTrips(): TripsContextValue {
  const value = useContext(TripsContext)
  if (value === null) throw new Error('useTrips must be used inside <TripsProvider>')
  return value
}
