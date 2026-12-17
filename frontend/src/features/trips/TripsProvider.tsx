import { type ReactNode, useEffect, useEffectEvent, useState } from 'react'
import { type ApiError, toApiError } from '../../lib/api/client.ts'
import { useAuth } from '../auth/authContext.ts'
import { type NewTrip, addTripCity, createTrip, fetchTrips } from './api.ts'
import { TripsContext } from './tripsContext.ts'
import type { TripSummary } from './types.ts'

/**
 * The signed-in user's trips, shared by the dashboard card, the glowing routes on the globe
 * and the "Plan a trip" form of the destination panel. The list is stored with the user it
 * belongs to, so another account never sees it.
 */
export function TripsProvider({ children }: { children: ReactNode }) {
  const { status, user, withToken, openDialog } = useAuth()
  const [data, setData] = useState<{ owner: string; list: TripSummary[] } | null>(null)
  const [loadedFor, setLoadedFor] = useState<string | null>(null)
  const [error, setError] = useState<ApiError | null>(null)
  const [attempt, setAttempt] = useState(0)
  const userId = status === 'signed-in' ? (user?.id ?? null) : null
  const items = userId !== null && data?.owner === userId ? data.list : null
  const requestKey = userId === null ? null : `${userId}#${attempt}`

  const load = useEffectEvent((signal: AbortSignal) =>
    withToken((token) => fetchTrips(token, signal)),
  )
  const store = useEffectEvent((list: TripSummary[]) => {
    if (userId !== null) setData({ owner: userId, list })
  })

  useEffect(() => {
    if (requestKey === null) return
    const controller = new AbortController()
    load(controller.signal).then(
      (list) => {
        store(list)
        setError(null)
        setLoadedFor(requestKey)
      },
      (caught: unknown) => {
        if (controller.signal.aborted) return
        setError(toApiError(caught))
        setLoadedFor(requestKey)
      },
    )
    return () => controller.abort()
  }, [requestKey])

  const reload = () => setAttempt((count) => count + 1)

  async function create(trip: NewTrip): Promise<TripSummary | null> {
    if (userId === null) {
      openDialog('sign-in', 'Sign in to plan trips and see their routes on your globe.')
      return null
    }
    try {
      const created = await withToken((token) => createTrip(token, trip))
      reload()
      return created
    } catch (caught) {
      throw toApiError(caught)
    }
  }

  async function addCity(tripId: string, cityId: string): Promise<void> {
    if (userId === null) {
      openDialog('sign-in', 'Sign in to plan trips and see their routes on your globe.')
      return
    }
    try {
      await withToken((token) => addTripCity(token, tripId, cityId))
      reload()
    } catch (caught) {
      throw toApiError(caught)
    }
  }

  return (
    <TripsContext
      value={{
        items,
        isLoading: requestKey !== null && loadedFor !== requestKey,
        error: userId === null ? null : error,
        retry: reload,
        create,
        addCity,
      }}
    >
      {children}
    </TripsContext>
  )
}
