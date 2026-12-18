import { useEffect, useMemo, useState } from 'react'
import { CalendarIcon, PlusIcon, SuitcaseIcon } from '../../../components/icons.tsx'
import { useAuth } from '../../auth/authContext.ts'
import type { CountryOption } from '../../destinations/types.ts'
import { PassportCard } from '../../passport/PassportCard.tsx'
import {
  EmptyState,
  Eyebrow,
  PageShell,
  primaryButton,
  secondaryButton,
} from '../../dashboard/pageUi.tsx'
import { describeTripError } from '../api.ts'
import { useTrips } from '../tripsContext.ts'
import { type TripStatus, tripStatus } from '../types.ts'
import { TripCard } from './TripCard.tsx'

type Filter = 'all' | TripStatus

const STATS: { status: TripStatus; label: string }[] = [
  { status: 'upcoming', label: 'Upcoming' },
  { status: 'ongoing', label: 'Ongoing' },
  { status: 'completed', label: 'Completed' },
]

/** Ongoing first, then upcoming by start date, then completed (most recent first). */
const ORDER: Record<TripStatus, number> = { ongoing: 0, upcoming: 1, completed: 2 }

/** My trips: the user's trips as a visual dashboard (GET /trips, through the trips context). */
export function MyTripsPage({
  onOpenTrip,
  countries,
}: {
  onOpenTrip: (tripId: string) => void
  /** Countries for the passport's "add a stamp" list. */
  countries: CountryOption[]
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

  let body
  if (status === 'checking' || (status === 'signed-in' && trips.isLoading && items === null)) {
    body = (
      <div aria-hidden="true" className="grid gap-x-7 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
        {[0, 1, 2].map((index) => (
          <div key={index} className="flex flex-col gap-3">
            <div className="aspect-[4/3] rounded-[1.25rem] bg-ink/6 motion-safe:animate-pulse" />
            <div className="h-4 w-1/3 rounded bg-ink/6" />
            <div className="h-6 w-2/3 rounded bg-ink/6" />
          </div>
        ))}
      </div>
    )
  } else if (status === 'signed-out') {
    body = (
      <EmptyState
        icon={<SuitcaseIcon className="size-7" />}
        title="Your trips live here"
        action={
          <button
            type="button"
            onClick={() => openDialog('sign-in', 'Sign in to see and plan your trips.')}
            className={primaryButton}
          >
            Sign in
          </button>
        }
      >
        Sign in to plan trips with dates and stops, and keep every journey in one place.
      </EmptyState>
    )
  } else if (trips.error !== null && items === null) {
    body = (
      <EmptyState
        tone="error"
        title="Your trips could not be loaded"
        action={
          <button type="button" onClick={trips.retry} className={secondaryButton}>
            Try again
          </button>
        }
      >
        {describeTripError(trips.error)}
      </EmptyState>
    )
  } else if (sorted.length === 0) {
    body = (
      <EmptyState
        icon={<CalendarIcon className="size-7" strokeWidth="2.1" />}
        title="No trips planned yet"
        action={
          <button type="button" onClick={create} className={primaryButton}>
            <PlusIcon className="size-5" strokeWidth="2.6" />
            Create your first trip
          </button>
        }
      >
        Name it, pick your dates and choose the cities you want to see.
      </EmptyState>
    )
  } else {
    body = (
      <>
        <div
          role="group"
          aria-label="Show trips"
          className="no-scrollbar -mx-1 mb-8 flex gap-1 overflow-x-auto px-1"
        >
          {(['all', ...STATS.map((item) => item.status)] as Filter[]).map((value) => {
            const active = filter === value
            const count = value === 'all' ? sorted.length : counts[value]
            return (
              <button
                key={value}
                type="button"
                aria-pressed={active}
                onClick={() => setFilter(value)}
                className={`h-10 shrink-0 rounded-full px-4 text-sm font-bold transition-colors ${
                  active ? 'bg-navy text-white' : 'text-navy hover:bg-ink/5'
                }`}
              >
                {value === 'all' ? 'All trips' : STATS.find((item) => item.status === value)?.label}
                <span className={`ml-1.5 ${active ? 'text-white/70' : 'text-ink-muted'}`}>
                  {count}
                </span>
              </button>
            )
          })}
        </div>
        {shown.length === 0 ? (
          <p className="rounded-[1.25rem] bg-white px-6 py-10 text-center text-ink-muted ring-1 ring-ink/6">
            No {filter} trips.
          </p>
        ) : (
          <ul className="grid gap-x-7 gap-y-12 sm:grid-cols-2 lg:grid-cols-3">
            {shown.map((trip) => (
              <li key={trip.id} className="flex">
                <TripCard
                  trip={trip}
                  highlighted={trips.highlightId === trip.id}
                  onView={() => onOpenTrip(trip.id)}
                />
              </li>
            ))}
          </ul>
        )}
      </>
    )
  }

  return (
    <PageShell label="My trips">
      <header className="mb-10 flex flex-col gap-8 border-b border-ink/8 pb-10 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex flex-col gap-3">
          <Eyebrow>Your journeys</Eyebrow>
          <h1
            id="dashboard-trips-title"
            tabIndex={-1}
            className="text-[2.6rem] leading-[1.02] font-extrabold tracking-[-0.035em] text-navy outline-none sm:text-[3.6rem]"
          >
            My Trips
          </h1>
          <p className="text-lg text-ink-muted">Every journey starts with a plan.</p>
        </div>
        <div className="flex flex-col gap-6 sm:flex-row sm:items-end lg:gap-10">
          {status === 'signed-in' && items !== null && (
            <dl className="flex gap-8">
              {STATS.map((item) => (
                <div key={item.status} className="flex flex-col">
                  <dt className="order-2 text-sm font-semibold text-ink-muted">{item.label}</dt>
                  <dd className="order-1 text-[2.2rem] leading-none font-extrabold tracking-tight text-navy tabular-nums">
                    {counts[item.status]}
                  </dd>
                </div>
              ))}
            </dl>
          )}
          <button type="button" onClick={create} className={`${primaryButton} h-13 px-7`}>
            <PlusIcon className="size-5" strokeWidth="2.6" />
            Create New Trip
          </button>
        </div>
      </header>
      {body}
      {status === 'signed-in' && (
        <div className="mt-12 max-w-xl">
          <PassportCard countries={countries} />
        </div>
      )}
    </PageShell>
  )
}
