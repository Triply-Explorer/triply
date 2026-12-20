import { useEffect, useEffectEvent, useState } from 'react'
import { type ApiError, toApiError } from '../../../lib/api/client.ts'
import { useAuth } from '../../auth/authContext.ts'
import { type Trip, isTripOwner } from '../types.ts'
import { type TripInvitation, type TripMember, fetchInvitations, fetchMembers } from './api.ts'

export interface Travellers {
  members: TripMember[] | null
  /** Owner only; null for others or while loading. */
  invitations: TripInvitation[] | null
  error: ApiError | null
  loading: boolean
  reload: () => void
}

/** The trip's travellers (and, for its owner, its invitations), read from the server. */
export function useTravellers(trip: Trip): Travellers {
  const { withToken } = useAuth()
  const [attempt, setAttempt] = useState(0)
  const owner = isTripOwner(trip)
  const key = `${trip.id}#${trip.role}#${attempt}`
  const [result, setResult] = useState<{
    key: string
    members: TripMember[] | null
    invitations: TripInvitation[] | null
    error: ApiError | null
  } | null>(null)

  const load = useEffectEvent((signal: AbortSignal) =>
    withToken((token) =>
      Promise.all([
        fetchMembers(token, trip.id, signal, trip.createdAt),
        owner ? fetchInvitations(token, trip.id, signal) : Promise.resolve(null),
      ]),
    ),
  )
  useEffect(() => {
    const controller = new AbortController()
    load(controller.signal).then(
      ([members, invitations]) => setResult({ key, members, invitations, error: null }),
      (caught: unknown) => {
        if (!controller.signal.aborted)
          setResult({ key, members: null, invitations: null, error: toApiError(caught) })
      },
    )
    return () => controller.abort()
  }, [key])

  const current = result?.key === key ? result : null
  // While reloading, keep showing the last list rather than flashing a skeleton.
  const shown = current ?? result
  return {
    members: shown?.members ?? null,
    invitations: shown?.invitations ?? null,
    error: current?.error ?? null,
    loading: current === null,
    reload: () => setAttempt((n) => n + 1),
  }
}
