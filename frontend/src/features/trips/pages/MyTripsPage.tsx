import { type ReactNode, useEffect, useMemo, useState } from 'react'
import { PlusIcon } from '../../../components/icons.tsx'
import { useAuth } from '../../auth/authContext.ts'
import { describeTripError } from '../api.ts'
import { pickNextTrip } from '../tripInsights.ts'
import { useTrips } from '../tripsContext.ts'
import { type Trip, type TripStatus, canEditTrip, tripStatus } from '../types.ts'
import { MidnightShell, MjNotice, mjGlassButton } from './midnightUi.tsx'
import { InvitationsCard } from '../InvitationsCard.tsx'
import { TripPlanner } from '../TripPlanner.tsx'
import { NextTripHero } from './NextTripHero.tsx'
import { TravelCircle } from './TravelCircle.tsx'
import { AddCityDialog } from '../atlas/AddCityDialog.tsx'
import { AtlasCover } from '../atlas/AtlasCover.tsx'
import { type AtlasFocus, TravelAtlas } from '../atlas/TravelAtlas.tsx'
import { TravelMemories } from '../atlas/TravelMemories.tsx'
import './myTrips.css'
import '../atlas/atlas.css'

type Filter = 'all' | TripStatus

const STATS: { status: TripStatus; label: string }[] = [
  { status: 'upcoming', label: 'Upcoming' },
  { status: 'ongoing', label: 'Ongoing' },
  { status: 'completed', label: 'Completed' },
]

/** Ongoing first, then upcoming by start date, then completed (most recent first). */
const ORDER: Record<TripStatus, number> = { ongoing: 0, upcoming: 1, completed: 2 }

/**
 * Which element carried the photo into a trip, so the same one takes it back on the way out
 * (a view-transition name must be unique on the page). Kept across mounts of this page.
 */
let lastCover: { tripId: string; origin: 'card' | 'atlas' } | null = null

/** The journal's title page: a short header, the counts and the main action. */
function JournalHeader({
  counts,
  onCreate,
}: {
  counts: Record<TripStatus, number> | null
  onCreate: () => void
}) {
  return (
    <header className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
      <div className="flex flex-col gap-3">
        <p className="ja-eyebrow">Travel journal</p>
        <h1
          id="dashboard-trips-title"
          tabIndex={-1}
          className="ja-serif text-[clamp(2.6rem,6vw,4.6rem)] leading-[0.95] outline-none"
        >
          My <em>Trips</em>
        </h1>
      </div>
      <div className="flex flex-col gap-5 sm:flex-row sm:items-end lg:gap-9">
        {counts !== null && (
          <dl className="flex gap-7">
            {STATS.map((item) => (
              <div key={item.status} className="ja-stat flex flex-col gap-1">
                <dt className="order-2">{item.label}</dt>
                <dd className="order-1 tabular-nums">{counts[item.status]}</dd>
              </div>
            ))}
          </dl>
        )}
        <button type="button" onClick={onCreate} className="ja-button-gold h-12 px-6">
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
}: {
  onOpenTrip: (tripId: string) => void
  onExplore: () => void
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
  const counts = useMemo(() => {
    const result: Record<TripStatus, number> = { upcoming: 0, ongoing: 0, completed: 0 }
    for (const trip of sorted) result[tripStatus(trip)] += 1
    return result
  }, [sorted])
  const shown = filter === 'all' ? sorted : sorted.filter((trip) => tripStatus(trip) === filter)
  const mapped = sorted.some((trip) => trip.destinations.length > 0)
  const nextTrip = useMemo(() => pickNextTrip(sorted), [sorted])
  // The day-by-day planner, opened from the next-journey card.
  const [planningId, setPlanningId] = useState<string | null>(null)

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
  const [focus, setFocus] = useState<AtlasFocus | null>(null)
  const addCity = (tripId: string | null = null) => {
    if (status !== 'signed-in') {
      openDialog('sign-in', 'Sign in to add cities to your trips.')
      return
    }
    setAdding({ tripId })
  }
  const emptyTrip = sorted.find((trip) => trip.destinations.length === 0 && canEditTrip(trip))
  const edit = (trip: Trip) => trips.openPlanner({ kind: 'view', tripId: trip.id })

  /** Names the photo the trip opens from, so it grows into the journey's opening. */
  function open(trip: Trip, origin: 'card' | 'atlas', cover: HTMLElement | null) {
    for (const element of document.querySelectorAll<HTMLElement>('[data-trip-cover]')) {
      element.style.viewTransitionName = ''
    }
    if (cover !== null) cover.style.viewTransitionName = `trip-${trip.id}`
    lastCover = { tripId: trip.id, origin }
    onOpenTrip(trip.id)
  }

  let body: ReactNode
  if (status === 'checking' || (status === 'signed-in' && trips.isLoading && items === null)) {
    body = (
      <div aria-hidden="true" className="flex flex-col gap-10">
        <div className="ja-skeleton h-[min(44rem,72svh)]! rounded-[1.4rem]!" />
        <div className="ja-skeleton h-80! rounded-[1.2rem]!" />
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
  } else if (sorted.length === 0) {
    body = (
      <>
        <AtlasCover
          eyebrow="A new travel journal"
          title={
            <>
              Start your <em>journey</em>
            </>
          }
          actions={
            <>
              <button type="button" onClick={() => addCity()} className="ja-button-gold">
                + Add your first city
              </button>
              <button type="button" onClick={create} className="ja-button-ghost">
                Plan a new trip
              </button>
            </>
          }
        >
          Pick a city you are dreaming of, and it becomes the first mark on your atlas. Add more,
          and your routes draw themselves.
        </AtlasCover>
        <div className="ja-circle-band">
          <TravelCircle trips={sorted} onCreate={create} />
        </div>
      </>
    )
  } else {
    body = (
      <>
        {nextTrip !== null && (
          <NextTripHero
            trip={nextTrip}
            onOpen={(trip, cover) => open(trip, 'card', cover)}
            onPlan={(trip) => setPlanningId(trip.id)}
          />
        )}

        <section aria-labelledby="memories-title" className="flex flex-col gap-7">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div className="flex flex-col gap-1.5">
              <p className="ja-eyebrow">Travel memories</p>
              <h2
                id="memories-title"
                className="ja-serif text-[clamp(1.7rem,3vw,2.4rem)] leading-none"
              >
                Every <em>journey</em>
              </h2>
            </div>
            <div
              role="group"
              aria-label="Show trips"
              className="no-scrollbar -mx-1 flex gap-1 overflow-x-auto px-1"
            >
              {(['all', ...STATS.map((item) => item.status)] as Filter[]).map((value) => {
                const count = value === 'all' ? sorted.length : counts[value]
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
              namedId={lastCover?.origin === 'card' ? lastCover.tripId : null}
              onOpen={(trip, cover) => open(trip, 'card', cover)}
              onEdit={edit}
              onAddCity={(trip) => addCity(trip.id)}
            />
          )}
        </section>

        {mapped ? (
          <TravelAtlas
            trips={sorted}
            onOpenTrip={(trip) => open(trip, 'atlas', null)}
            onAddCity={() => addCity()}
            focus={focus}
          />
        ) : (
          <AtlasCover
            eyebrow="Your atlas is ready"
            title={
              <>
                Add a <em>city</em>
              </>
            }
            actions={
              <>
                <button
                  type="button"
                  onClick={() => addCity(emptyTrip?.id ?? null)}
                  className="ja-button-gold"
                >
                  + Add a City{emptyTrip !== undefined ? ` to ${emptyTrip.name}` : ''}
                </button>
                <button type="button" onClick={create} className="ja-button-ghost">
                  Plan a new trip
                </button>
              </>
            }
          >
            Your trips have no cities yet. Add one and it appears on your atlas, with its route as
            the journey grows.
          </AtlasCover>
        )}

        <div className="ja-circle-band">
          <TravelCircle trips={sorted} onCreate={create} />
        </div>
      </>
    )
  }

  return (
    <MidnightShell label="My Trips" className="ja-paper sky">
      <div className="ja-page relative mx-auto flex w-full max-w-[84rem] flex-col gap-12 px-4 pt-28 pb-28 sm:gap-16 sm:px-8 sm:pt-32 lg:px-12">
        <JournalHeader
          counts={status === 'signed-in' && items !== null ? counts : null}
          onCreate={create}
        />
        {/* E-mail invitations waiting for an answer (api-contract §7.8); nothing when none. */}
        <InvitationsCard onOpenTrip={onOpenTrip} />
        {body}
      </div>
      {planningId !== null && (
        <TripPlanner tripId={planningId} onClose={() => setPlanningId(null)} />
      )}
      {adding !== null && (
        <AddCityDialog
          tripId={adding.tripId}
          onAdded={(city) => setFocus({ city, at: Date.now() })}
          onClose={() => setAdding(null)}
        />
      )}
    </MidnightShell>
  )
}
