import { type ReactNode, useEffect, useMemo, useState } from 'react'
import { PlusIcon } from '../../../components/icons.tsx'
import { AiItinerary } from '../../ai/LazyAiItinerary.tsx'
import { TriplyAi } from '../../ai/LazyTriplyAi.tsx'
import type { AiWorkspaceStart } from '../../ai/TriplyAiWorkspace.tsx'
import { TriplyAiLauncher } from '../../ai/TriplyAiLauncher.tsx'
import { useAuth } from '../../auth/authContext.ts'
import { describeTripError } from '../api.ts'
import { pickNextTrip } from '../tripInsights.ts'
import { useTrips } from '../tripsContext.ts'
import { type Trip, type TripStatus, tripStatus } from '../types.ts'
import { MidnightShell, MjNotice, mjGlassButton } from './midnightUi.tsx'
import { InvitationsCard } from '../InvitationsCard.tsx'
import { TripPlanner } from '../TripPlanner.tsx'
import { NextTripEmpty, NextTripHero } from './NextTripHero.tsx'
import { TravelCircle } from './TravelCircle.tsx'
import { AddCityDialog } from '../atlas/AddCityDialog.tsx'
import { AtlasCover } from '../atlas/AtlasCover.tsx'
import { TravelMemories } from '../atlas/TravelMemories.tsx'
import { TripCalendar } from './TripCalendar.tsx'
import './myTrips.css'
import '../atlas/atlas.css'
import './myTripsJournal.css'

type Filter = 'all' | TripStatus

const STATS: { status: TripStatus; label: string }[] = [
  { status: 'upcoming', label: 'Upcoming' },
  { status: 'ongoing', label: 'Ongoing' },
  { status: 'completed', label: 'Completed' },
]

/** Ongoing first, then upcoming by start date, then completed (most recent first). */
const ORDER: Record<TripStatus, number> = { ongoing: 0, upcoming: 1, completed: 2 }

function countByStatus(trips: readonly Trip[]): Record<TripStatus, number> {
  const result: Record<TripStatus, number> = { upcoming: 0, ongoing: 0, completed: 0 }
  for (const trip of trips) result[tripStatus(trip)] += 1
  return result
}

/**
 * Which element carried the photo into a trip, so the same one takes it back on the way out
 * (a view-transition name must be unique on the page). Kept across mounts of this page.
 */
let lastCover: { tripId: string } | null = null

/** Compact dashboard controls; the page name remains available to assistive technology. */
function JournalHeader({
  counts,
  onCreate,
}: {
  counts: Record<TripStatus, number> | null
  onCreate: () => void
}) {
  return (
    <header className="mt-dashboard-head flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
      <h1 id="dashboard-trips-title" tabIndex={-1} className="sr-only">
        My Trips
      </h1>
      <div className="flex flex-wrap items-center gap-3 sm:gap-5">
        {counts !== null && (
          <dl className="mt-dashboard-stats flex flex-wrap items-center gap-2 sm:gap-3">
            {STATS.map((item) => (
              <div key={item.status} className="mt-dashboard-stat flex items-baseline gap-2">
                <dt>{item.label}</dt>
                <dd className="tabular-nums">{counts[item.status]}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onCreate}
          className="ja-button-gold mt-plan-button h-11 px-5"
        >
          <PlusIcon className="size-5" strokeWidth="2.6" />
          Plan a new trip
        </button>
      </div>
    </header>
  )
}

/** My Trips: the travel journal atlas and the user's trips (GET /trips, via the trips context). */
export function MyTripsPage({
  onOpenTrip,
  onExplore,
  transitionComplete,
}: {
  onOpenTrip: (tripId: string) => void
  onExplore: () => void
  transitionComplete: boolean
}) {
  const { status, openDialog } = useAuth()
  const trips = useTrips()
  const [chosenFilter, setFilter] = useState<Filter>('all')
  // A trip just created or saved is always shown, whatever the filter.
  const filter: Filter = trips.highlightId !== null ? 'all' : chosenFilter
  const items = trips.items

  const sorted = useMemo(
    () =>
      [...(items ?? [])].sort((a, b) => {
        const sa = tripStatus(a)
        const sb = tripStatus(b)
        if (sa !== sb) return ORDER[sa] - ORDER[sb]
        return sa === 'completed'
          ? b.endDate.localeCompare(a.endDate)
          : a.startDate.localeCompare(b.startDate)
      }),
    [items],
  )
  const counts = useMemo(() => countByStatus(sorted), [sorted])
  const nextTrip = useMemo(() => pickNextTrip(sorted), [sorted])
  // The featured trip sits beside the calendar; the cards below are the other trips.
  const rest = useMemo(
    () => (nextTrip === null ? sorted : sorted.filter((trip) => trip.id !== nextTrip.id)),
    [sorted, nextTrip],
  )
  const restCounts = useMemo(() => countByStatus(rest), [rest])
  const shown = filter === 'all' ? rest : rest.filter((trip) => tripStatus(trip) === filter)
  // The day-by-day planner, opened from the next-journey card.
  const [planningId, setPlanningId] = useState<string | null>(null)
  // Triply AI: a new plan, or one trip with the assistant.
  const [aiStart, setAiStart] = useState<AiWorkspaceStart | null>(null)
  const openAi = (start: AiWorkspaceStart) => {
    if (status !== 'signed-in') {
      openDialog('sign-in', 'Sign in to plan trips with Triply AI.')
      return
    }
    setAiStart(start)
  }
  // The AI itinerary of one trip (view, generate, save, PDF).
  const [itineraryId, setItineraryId] = useState<string | null>(null)
  const openItinerary = (trip: Trip) => {
    if (status !== 'signed-in') {
      openDialog('sign-in', 'Sign in to see AI itineraries of your trips.')
      return
    }
    setItineraryId(trip.id)
  }

  // A trip just created or saved scrolls into view.
  const highlightId = trips.highlightId
  useEffect(() => {
    if (highlightId === null) return
    requestAnimationFrame(() =>
      document
        .querySelector(`[data-trip-id="${CSS.escape(highlightId)}"]`)
        ?.scrollIntoView({ block: 'center', behavior: 'smooth' }),
    )
  }, [highlightId, items?.length])

  const create = () => trips.openPlanner({ kind: 'create' })
  // "+ Add a City": closed, open (optionally for one trip); the city added is shown on the map.
  const [adding, setAdding] = useState<{ tripId: string | null } | null>(null)
  const addCity = (tripId: string | null = null) => {
    if (status !== 'signed-in') {
      openDialog('sign-in', 'Sign in to add cities to your trips.')
      return
    }
    setAdding({ tripId })
  }
  const edit = (trip: Trip) => trips.openPlanner({ kind: 'view', tripId: trip.id })

  /** Names the photo the trip opens from, so it grows into the journey's opening. */
  function open(trip: Trip, cover: HTMLElement | null) {
    for (const element of document.querySelectorAll<HTMLElement>('[data-trip-cover]')) {
      element.style.viewTransitionName = ''
    }
    if (cover !== null) cover.style.viewTransitionName = `trip-${trip.id}`
    lastCover = { tripId: trip.id }
    onOpenTrip(trip.id)
  }

  let body: ReactNode
  if (status === 'checking' || (status === 'signed-in' && trips.isLoading && items === null)) {
    body = (
      <div aria-hidden="true" className="flex flex-col gap-10">
        <div className="mt-feature-row">
          <div className="ja-skeleton h-[min(32rem,70svh)]! rounded-[1.6rem]!" />
          <div className="ja-skeleton h-[min(32rem,70svh)]! rounded-[1.6rem]!" />
        </div>
        <div className="ja-skeleton h-80! rounded-[1.4rem]!" />
      </div>
    )
  } else if (status === 'signed-out') {
    body = (
      <AtlasCover
        eyebrow="Your travel journal"
        title={
          <>
            Every journey <em>begins here</em>
          </>
        }
        actions={
          <>
            <button
              type="button"
              onClick={() => openDialog('sign-in', 'Sign in to see and plan your trips.')}
              className="ja-button-gold"
            >
              Sign in to open your atlas
            </button>
            <button type="button" onClick={onExplore} className="ja-button-ghost">
              Explore destinations
            </button>
          </>
        }
      >
        Sign in to pin the cities you travel to on your own atlas, and keep every journey in one
        place.
      </AtlasCover>
    )
  } else if (trips.error !== null && items === null) {
    body = (
      <div className="ja-circle-band">
        <MjNotice
          tone="error"
          title="Your trips could not be loaded"
          action={
            <button type="button" onClick={trips.retry} className={mjGlassButton}>
              Try again
            </button>
          }
        >
          {describeTripError(trips.error)}
        </MjNotice>
      </div>
    )
  } else {
    body = (
      <>
        {/* The journal calendar on the left, the featured journey on the right. */}
        <div className="mt-feature-row">
          <TripCalendar trips={sorted} onOpenTrip={onOpenTrip} />
          {nextTrip !== null ? (
            <NextTripHero
              trip={nextTrip}
              animationReady={transitionComplete}
              onOpen={(trip, cover) => open(trip, cover)}
              onPlan={(trip) => setPlanningId(trip.id)}
              onItinerary={openItinerary}
            />
          ) : (
            <NextTripEmpty
              hasTrips={sorted.length > 0}
              animationReady={transitionComplete}
              onCreate={create}
              onAddCity={() => addCity()}
            />
          )}
        </div>

        {rest.length > 0 && (
          <section aria-labelledby="memories-title" className="mt-memories-section">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <h2 id="memories-title" className="mt-memories-title">
                {nextTrip === null ? 'Your trips' : 'More journeys'}
              </h2>
              <div
                role="group"
                aria-label="Show trips"
                className="no-scrollbar -mx-1 flex gap-1 overflow-x-auto px-1"
              >
                {(['all', ...STATS.map((item) => item.status)] as Filter[]).map((value) => {
                  const count = value === 'all' ? rest.length : restCounts[value]
                  return (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={filter === value}
                      onClick={() => setFilter(value)}
                      className="ja-filter shrink-0"
                    >
                      {value === 'all' ? 'All' : STATS.find((item) => item.status === value)?.label}
                      <span className="ml-1.5 tabular-nums opacity-60">{count}</span>
                    </button>
                  )
                })}
              </div>
            </div>

            {shown.length === 0 ? (
              <p className="ja-muted rounded-[1.2rem] border border-dashed border-[var(--ja-line)] px-6 py-12 text-center">
                No {filter} trips yet.
              </p>
            ) : (
              <TravelMemories
                trips={shown}
                highlightId={trips.highlightId}
                namedId={lastCover?.tripId ?? null}
                transitionComplete={transitionComplete}
                onOpen={(trip, cover) => open(trip, cover)}
                onEdit={edit}
                onAddCity={(trip) => addCity(trip.id)}
                onItinerary={openItinerary}
              />
            )}
          </section>
        )}

        <TravelCircle trips={sorted} onCreate={create} />
      </>
    )
  }

  return (
    <MidnightShell label="My Trips" className="ja-paper">
      <div className="ja-page mt-dashboard-page relative mx-auto flex w-full max-w-[84rem] flex-col gap-8 px-4 pt-24 pb-32 sm:gap-10 sm:px-8 sm:pt-28 lg:px-12">
        <JournalHeader
          counts={status === 'signed-in' && items !== null ? counts : null}
          onCreate={create}
        />
        {/* E-mail invitations waiting for an answer (api-contract §7.8); nothing when none. */}
        <InvitationsCard onOpenTrip={onOpenTrip} />
        {body}
      </div>
      {planningId !== null && (
        <TripPlanner
          tripId={planningId}
          onClose={() => setPlanningId(null)}
          onOpenAi={() => {
            setPlanningId(null)
            openAi({ kind: 'trip', tripId: planningId })
          }}
        />
      )}
      {itineraryId !== null && (
        <AiItinerary
          tripId={itineraryId}
          onClose={() => setItineraryId(null)}
          onRefine={() => {
            setItineraryId(null)
            openAi({ kind: 'trip', tripId: itineraryId })
          }}
        />
      )}
      {/* Triply AI's floating launcher (the page keeps pb-32 free for it at the bottom). */}
      <TriplyAiLauncher onClick={() => openAi({ kind: 'new' })} />
      {aiStart !== null && <TriplyAi start={aiStart} onClose={() => setAiStart(null)} />}
      {adding !== null && (
        <AddCityDialog
          tripId={adding.tripId}
          onAdded={() => undefined}
          onClose={() => setAdding(null)}
        />
      )}
    </MidnightShell>
  )
}
