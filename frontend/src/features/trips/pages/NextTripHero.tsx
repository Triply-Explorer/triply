import { type ReactNode, useRef } from 'react'
import { PlusIcon, RouteIcon } from '../../../components/icons.tsx'
import { TriplyAiMark } from '../../ai/TriplyAiMark.tsx'
import { RoleChip } from '../sharing/RoleChip.tsx'
import { tripDays } from '../tripInsights.ts'
import { type Trip, formatTripDates } from '../types.ts'
import { NextDeparture } from './NextDeparture.tsx'
import { TripPhoto, TripPhotoCredit } from './TripCard.tsx'
import { useScrollEntrance } from './midnightMotion.ts'

/** The scroll-driven entrance shared by the featured trip and its empty state. */
function FeatureEntrance({
  ready,
  tripId,
  children,
}: {
  ready: boolean
  tripId?: string
  children: ReactNode
}) {
  const [ref, entered] = useScrollEntrance<HTMLDivElement>(ready)
  return (
    <div
      ref={ref}
      data-trip-id={tripId}
      data-entered={entered ? '' : undefined}
      className="mt-enter mt-feature-wrap"
    >
      {children}
    </div>
  )
}

/**
 * The featured journey beside the calendar: the trip's cinematic photo fills the card, the
 * countdown floats on it, and a glass panel carries the name, dates, route and the two
 * things one does next: open the trip, or plan it day by day.
 */
export function NextTripHero({
  trip,
  onOpen,
  onPlan,
  onItinerary,
  animationReady,
}: {
  trip: Trip
  onOpen: (trip: Trip, cover: HTMLElement | null) => void
  onPlan: (trip: Trip) => void
  onItinerary: (trip: Trip) => void
  animationReady: boolean
}) {
  const coverRef = useRef<HTMLDivElement>(null)
  const days = tripDays(trip)
  const shared = trip.role !== 'owner'

  return (
    <FeatureEntrance ready={animationReady} tripId={trip.id}>
      <section aria-labelledby="next-trip-title" className="mt-feature">
        <div ref={coverRef} className="mt-feature-photo" aria-hidden="true">
          <TripPhoto trip={trip} large className="absolute inset-0" />
        </div>
        <span aria-hidden="true" className="mt-feature-shade" />
        <span aria-hidden="true" className="mt-feature-sheen" />

        <NextDeparture trip={trip} className="mt-feature-countdown" />

        <div className="mt-feature-panel">
          <h2 id="next-trip-title" className="mt-feature-title">
            {trip.name}
          </h2>
          <p className="mt-feature-meta">
            {formatTripDates(trip)} · {days} {days === 1 ? 'day' : 'days'}
          </p>
          {shared && (
            <p className="flex flex-wrap items-center gap-2 text-sm">
              <RoleChip role={trip.role} />
              {trip.owner !== undefined && (
                <span className="text-[#aeb9c8]">Planned by {trip.owner.displayName}</span>
              )}
            </p>
          )}

          {trip.destinations.length > 0 ? (
            <ol aria-label="Route" className="mt-feature-route">
              {trip.destinations.map((city, index) => (
                <li key={city.id}>
                  {index > 0 && (
                    <span aria-hidden="true" className="mt-feature-route-arrow">
                      →
                    </span>
                  )}
                  <span className="mt-feature-stop">
                    {city.name}
                    <small>{city.countryCode}</small>
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-sm text-[#aeb9c8]">
              No cities yet: open the trip to add the first one.
            </p>
          )}

          <div className="mt-feature-actions">
            <button
              type="button"
              onClick={() =>
                onOpen(trip, coverRef.current?.querySelector('[data-trip-cover]') ?? null)
              }
              className="mt-pill mt-pill-gold"
            >
              Open the trip
            </button>
            <button type="button" onClick={() => onPlan(trip)} className="mt-pill">
              <RouteIcon className="size-4" />
              Day-by-day plan
            </button>
            <button type="button" onClick={() => onItinerary(trip)} className="mt-pill mt-pill-ai">
              <TriplyAiMark className="size-5" />
              View AI itinerary
            </button>
          </div>
        </div>

        <TripPhotoCredit trip={trip} large className="mt-feature-credit" />
      </section>
    </FeatureEntrance>
  )
}

/**
 * Beside the calendar when no trip is ongoing or upcoming: no sample trip, just the way to
 * the next one (and, with no trip at all, to the first city).
 */
export function NextTripEmpty({
  hasTrips,
  animationReady,
  onCreate,
  onAddCity,
}: {
  hasTrips: boolean
  animationReady: boolean
  onCreate: () => void
  onAddCity: () => void
}) {
  return (
    <FeatureEntrance ready={animationReady}>
      <section aria-labelledby="next-trip-title" className="mt-feature mt-feature-empty">
        <svg aria-hidden="true" viewBox="0 0 320 200" className="mt-feature-empty-art">
          <path className="mt-empty-orbit" d="M30 150C80 40 240 20 290 110" pathLength={1} />
          <path
            className="mt-empty-orbit is-faint"
            d="M20 90C110 170 230 170 300 60"
            pathLength={1}
          />
          <circle className="mt-empty-node" cx="30" cy="150" r="4" />
          <circle className="mt-empty-node is-gold" cx="290" cy="110" r="5" />
          <circle className="mt-empty-node" cx="300" cy="60" r="3" />
        </svg>
        <div className="mt-feature-panel">
          <h2 id="next-trip-title" className="mt-feature-title">
            {hasTrips ? 'No journey on the horizon' : 'Your first journey'}
          </h2>
          <p className="mt-feature-meta">
            {hasTrips
              ? 'Every trip so far is a memory. Pick the dates for the next one.'
              : 'Pick a city you are dreaming of, and it becomes the first mark in your journal.'}
          </p>
          <div className="mt-feature-actions">
            <button type="button" onClick={onCreate} className="mt-pill mt-pill-gold">
              <PlusIcon className="size-4" strokeWidth="2.6" />
              Plan a new trip
            </button>
            {!hasTrips && (
              <button type="button" onClick={onAddCity} className="mt-pill">
                + Add your first city
              </button>
            )}
          </div>
        </div>
      </section>
    </FeatureEntrance>
  )
}
