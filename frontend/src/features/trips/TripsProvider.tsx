import { type ReactNode, useCallback, useEffect, useEffectEvent, useRef, useState } from 'react'
import { CheckIcon } from '../../components/icons.tsx'
import { type ApiError, toApiError } from '../../lib/api/client.ts'
import { useAuth } from '../auth/authContext.ts'
import {
  addTripDestination,
  createTrip,
  deleteTrip,
  fetchTrip,
  fetchTrips,
  removeTripDestination,
  updateTrip,
} from './api.ts'
import { parseDraftCities } from './plannerDraft.ts'
import TripDialog from './TripDialog.tsx'
import { type PlannerRequest, TripsContext } from './tripsContext.ts'
import type { Trip, TripDraft } from './types.ts'

const TOAST_MS = 3000
const HIGHLIGHT_MS = 4000

/** A planner request made while signed out, resumed after sign-in (survives a reload). */
const PENDING_KEY = 'triply.pendingPlanner'
const PENDING_MAX_AGE_MS = 30 * 60 * 1000

function savePending(request: PlannerRequest) {
  try {
    sessionStorage.setItem(PENDING_KEY, JSON.stringify({ at: Date.now(), request }))
  } catch {
    // Storage unavailable: the request is only lost after a reload.
  }
}

function takePending(): PlannerRequest | null {
  try {
    const raw = sessionStorage.getItem(PENDING_KEY)
    sessionStorage.removeItem(PENDING_KEY)
    if (raw === null) return null
    const parsed = JSON.parse(raw) as { at?: unknown; request?: unknown }
    if (typeof parsed.at !== 'number' || Date.now() - parsed.at > PENDING_MAX_AGE_MS) return null
    const request = parsed.request as Record<string, unknown> | null
    if (request?.kind === 'view' && typeof request.tripId === 'string') {
      return { kind: 'view', tripId: request.tripId }
    }
    if (request?.kind === 'create') {
      const destination = request.destination as Record<string, unknown> | undefined
      const country = request.country as Record<string, unknown> | undefined
      const cities = parseDraftCities(request.cities)
      return {
        ...(cities === undefined ? {} : { cities }),
        kind: 'create',
        ...(typeof destination?.id === 'string' && typeof destination.name === 'string'
          ? { destination: { id: destination.id, name: destination.name } }
          : {}),
        ...(typeof country?.code === 'string' &&
        /^[A-Z]{2}$/.test(country.code) &&
        typeof country.name === 'string'
          ? { country: { code: country.code, name: country.name } }
          : {}),
      }
    }
  } catch {
    // Unreadable entry: ignore it.
  }
  return null
}

const byStart = (a: Trip, b: Trip) =>
  a.startDate === b.startDate ? a.id.localeCompare(b.id) : a.startDate.localeCompare(b.startDate)

/** The signed-in user's trips, shared by the dashboard, the destination panel and the trip dialog. */
export function TripsProvider({ children }: { children: ReactNode }) {
  const { status, user, withToken, openDialog } = useAuth()
  const [data, setData] = useState<{ owner: string; list: Trip[] } | null>(null)
  const [loadedFor, setLoadedFor] = useState<string | null>(null)
  const [error, setError] = useState<ApiError | null>(null)
  const [attempt, setAttempt] = useState(0)
  // Kept with the user it was opened for: it never shows after signing out or for someone else.
  const [planner, setPlannerState] = useState<{ owner: string; request: PlannerRequest } | null>(
    null,
  )
  const [toast, setToast] = useState<{ key: number; text: string } | null>(null)
  const [highlightId, setHighlightId] = useState<string | null>(null)
  const navigatorRef = useRef<(() => void) | null>(null)
  const toastTimer = useRef<number | undefined>(undefined)
  const highlightTimer = useRef<number | undefined>(undefined)
  useEffect(
    () => () => {
      window.clearTimeout(toastTimer.current)
      window.clearTimeout(highlightTimer.current)
    },
    [],
  )
  const registerNavigator = useCallback((navigate: () => void) => {
    navigatorRef.current = navigate
    return () => {
      if (navigatorRef.current === navigate) navigatorRef.current = null
    }
  }, [])
  const userId = status === 'signed-in' ? (user?.id ?? null) : null
  const items = userId !== null && data?.owner === userId ? data.list : null
  const requestKey = userId === null ? null : `${userId}#${attempt}`

  const setList = (update: (list: Trip[]) => Trip[]) => {
    if (userId === null) return
    setData((current) => ({
      owner: userId,
      list: update(current?.owner === userId ? current.list : []).sort(byStart),
    }))
  }
  const upsert = (trip: Trip) =>
    setList((list) => [...list.filter((item) => item.id !== trip.id), trip])

  const load = useEffectEvent((signal: AbortSignal) =>
    withToken((token) => fetchTrips(token, signal)),
  )
  const store = useEffectEvent((owner: string, list: Trip[]) =>
    setData({ owner, list: [...list].sort(byStart) }),
  )

  useEffect(() => {
    if (requestKey === null || userId === null) return
    const controller = new AbortController()
    load(controller.signal).then(
      (list) => {
        store(userId, list)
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
  }, [requestKey, userId])

  // Resume what the user started before signing in; close the dialog on sign-out.
  const setPlanner = (request: PlannerRequest | null) =>
    setPlannerState(request === null || userId === null ? null : { owner: userId, request })
  const resume = useEffectEvent((pending: PlannerRequest) => setPlanner(pending))
  useEffect(() => {
    if (userId === null) return
    const pending = takePending()
    if (pending !== null) void Promise.resolve().then(() => resume(pending))
  }, [userId])

  function openPlanner(request: PlannerRequest) {
    if (userId !== null) {
      setPlanner(request)
      return
    }
    savePending(request)
    const what =
      request.kind === 'create' && (request.destination ?? request.country)
        ? `plan a trip to ${(request.destination ?? request.country)?.name}`
        : 'plan your trips'
    openDialog('sign-in', `Sign in to ${what}. We will open the planner right after.`)
  }

  const value = {
    items,
    isLoading: requestKey !== null && loadedFor !== requestKey,
    error: userId === null ? null : error,
    retry: () => setAttempt((count) => count + 1),
    create: async (draft: TripDraft, cityIds: string[]) => {
      const trip = await withToken((token) => createTrip(token, draft, cityIds))
      upsert(trip)
      return trip
    },
    update: async (tripId: string, draft: TripDraft) => {
      const trip = await withToken((token) => updateTrip(token, tripId, draft))
      upsert(trip)
      return trip
    },
    remove: async (tripId: string) => {
      try {
        await withToken((token) => deleteTrip(token, tripId))
      } catch (caught) {
        const apiError = toApiError(caught)
        if (apiError.status !== 404) throw apiError
      }
      setList((list) => list.filter((item) => item.id !== tripId))
    },
    addCity: async (tripId: string, cityId: string) => {
      const link = await withToken((token) => addTripDestination(token, tripId, cityId))
      setList((list) =>
        list.map((trip) =>
          trip.id === tripId ? { ...trip, destinations: [...trip.destinations, link] } : trip,
        ),
      )
      return link
    },
    removeCity: async (tripId: string, linkId: string) => {
      await withToken((token) => removeTripDestination(token, tripId, linkId))
      setList((list) =>
        list.map((trip) =>
          trip.id === tripId
            ? { ...trip, destinations: trip.destinations.filter((item) => item.id !== linkId) }
            : trip,
        ),
      )
    },
    refresh: async (tripId: string, signal?: AbortSignal) => {
      try {
        const trip = await withToken((token) => fetchTrip(token, tripId, signal))
        upsert(trip)
        return trip
      } catch (caught) {
        const apiError = toApiError(caught)
        if (apiError.status === 404) setList((list) => list.filter((item) => item.id !== tripId))
        throw caught
      }
    },
    adopt: upsert,
    forget: (tripId: string) => setList((list) => list.filter((item) => item.id !== tripId)),
    openPlanner,
    completeSave: (trip: Trip, verb: 'created' | 'saved') => {
      // Close first, then move: the dialog never reopens (no pending request is kept).
      setPlannerState(null)
      setToast({
        key: Date.now(),
        text: `“${trip.name}” ${verb === 'created' ? 'was created' : 'was saved'}.`,
      })
      setHighlightId(trip.id)
      window.clearTimeout(toastTimer.current)
      window.clearTimeout(highlightTimer.current)
      toastTimer.current = window.setTimeout(() => setToast(null), TOAST_MS)
      highlightTimer.current = window.setTimeout(() => setHighlightId(null), HIGHLIGHT_MS)
      navigatorRef.current?.()
    },
    highlightId,
    registerNavigator,
  }

  return (
    <TripsContext value={value}>
      {children}
      {planner !== null && planner.owner === userId && (
        <TripDialog request={planner.request} onClose={() => setPlanner(null)} />
      )}
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 top-[5.5rem] z-[60] flex justify-center px-4"
      >
        {toast !== null && (
          <p
            key={toast.key}
            className="enter-fade flex max-w-[min(28rem,100%)] items-center gap-2 rounded-full bg-emerald-600 px-5 py-3 text-sm font-bold text-white shadow-[0_16px_40px_-12px_rgb(4_120_87/0.6)]"
          >
            <CheckIcon className="size-5 shrink-0" strokeWidth="2.8" />
            <span className="truncate">{toast.text}</span>
          </p>
        )}
      </div>
    </TripsContext>
  )
}
