import { useRef } from 'react'
import { RouteIcon } from '../../../components/icons.tsx'
import { RoleChip } from '../sharing/RoleChip.tsx'
import { tripDays } from '../tripInsights.ts'
import { type Trip, formatTripDates, tripStatus } from '../types.ts'
import { NextDeparture } from './NextDeparture.tsx'
import { TripPhoto, TripPhotoCredit } from './TripCard.tsx'

/**
 * "Your next journey": the trip's photo, name, dates, its cities in order and a live
 * countdown, with the two things one does next: open the trip, or plan it day by day.
 */
export function NextTripHero({
  trip,
  onOpen,
  onPlan,
}: {
  trip: Trip
  onOpen: (trip: Trip, cover: HTMLElement | null) => void
  onPlan: (trip: Trip) => void
}) {
  const coverRef = useRef<HTMLDivElement>(null)
  const ongoing = tripStatus(trip) === 'ongoing'
  const days = tripDays(trip)
  const shared = trip.role !== 'owner'

  return (
    <section
      aria-labelledby="next-trip-title"
      data-trip-id={trip.id}
      className="ja-next grid overflow-hidden rounded-[1.6rem] border border-[var(--ja-line)] bg-[var(--ja-card)] lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]"
    >
      <div ref={coverRef} className="relative min-h-64 sm:min-h-80 lg:min-h-[26rem]">
        <TripPhoto trip={trip} large className="absolute inset-0" />
        <span
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-[#0d131c]/80 via-transparent to-transparent lg:bg-gradient-to-r lg:from-transparent lg:via-transparent lg:to-[#172131]"
        />
        <NextDeparture
          trip={trip}
          className="absolute bottom-4 left-4 w-[min(17rem,calc(100%-2rem))] backdrop-blur-md"
        />
        <TripPhotoCredit
          trip={trip}
          large
          className="absolute right-3 bottom-2 max-w-[60%] text-right"
        />
      </div>

      <div className="flex flex-col gap-6 p-6 sm:p-8 lg:p-10">
        <div className="flex flex-col gap-3">
          <p className="ja-eyebrow">{ongoing ? 'On the road now' : 'Your next journey'}</p>
          <h2
            id="next-trip-title"
            className="ja-serif text-[clamp(2rem,3.6vw,3.1rem)] leading-[1.02] break-words"
          >
            {trip.name}
          </h2>
          <p className="ja-muted text-sm font-semibold">
            {formatTripDates(trip)} · {days} {days === 1 ? 'day' : 'days'}
          </p>
          {shared && (
            <p className="flex flex-wrap items-center gap-2 text-sm">
              <RoleChip role={trip.role} />
              {trip.owner !== undefined && (
                <span className="ja-muted">Planned by {trip.owner.displayName}</span>
              )}
            </p>
          )}
        </div>

        {trip.destinations.length > 0 ? (
          <ol aria-label="Route" className="flex flex-wrap items-center gap-x-2 gap-y-2">
            {trip.destinations.map((city, index) => (
              <li key={city.id} className="flex items-center gap-2">
                {index > 0 && (
                  <span aria-hidden="true" className="text-[var(--ja-gold)]">
                    →
                  </span>
                )}
                <span className="rounded-full border border-[var(--ja-line)] px-3 py-1 text-sm font-semibold">
                  {city.name}
                  <span className="ja-muted ml-1.5 text-xs font-normal">{city.countryCode}</span>
                </span>
              </li>
            ))}
          </ol>
        ) : (
          <p className="ja-muted text-sm">No cities yet: open the trip to add the first one.</p>
        )}

        <div className="mt-auto flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() =>
              onOpen(trip, coverRef.current?.querySelector('[data-trip-cover]') ?? null)
            }
            className="ja-button-gold"
          >
            Open the trip
          </button>
          <button type="button" onClick={() => onPlan(trip)} className="ja-button-ghost">
            <RouteIcon className="size-4" />
            Day-by-day plan
          </button>
        </div>
      </div>
    </section>
  )
}
