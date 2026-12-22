import { useState } from 'react'
import { ArrowRightIcon, ChevronDownIcon } from '../../components/icons.tsx'
import { Reveal } from '../trips/pages/midnightUi.tsx'
import { RouteLine, TripPhoto } from '../trips/pages/TripCard.tsx'
import { type Trip, formatTripDates } from '../trips/types.ts'
import { tripDays } from '../trips/tripInsights.ts'

/** Journeys shown per year before "Show more". */
const FOLDED = 3

/**
 * Completed trips, newest first, under the year they ended. A long year shows its first few
 * journeys and opens the rest on request; `unfolded` shows every one (a single year in focus).
 */
function TimelineList({
  trips,
  onOpenTrip,
  unfolded,
}: {
  trips: Trip[]
  onOpenTrip: (tripId: string) => void
  unfolded: boolean
}) {
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set())
  const toggle = (year: string) =>
    setOpened((current) => {
      const next = new Set(current)
      if (next.has(year)) next.delete(year)
      else next.add(year)
      return next
    })
  const years = new Map<string, Trip[]>()
  for (const trip of trips) {
    const year = trip.endDate.slice(0, 4)
    years.set(year, [...(years.get(year) ?? []), trip])
  }
  return (
    <ol className="relative flex flex-col gap-10 pl-7 sm:pl-10">
      <span
        aria-hidden="true"
        className="mw-rail absolute top-2 bottom-2 left-[0.45rem] w-px sm:left-[0.7rem]"
      />
      {[...years].map(([year, items]) => {
        const open = unfolded || opened.has(year) || items.length <= FOLDED
        const shown = open ? items : items.slice(0, FOLDED)
        const listId = `world-timeline-${year}`
        return (
          <li key={year} className="flex flex-col gap-5">
            <h3 className="mt-display relative text-[2rem] leading-none font-light text-[#FFB27A]">
              <span
                aria-hidden="true"
                className="absolute top-1/2 -left-7 size-3 -translate-y-1/2 rounded-full bg-[#F47721] shadow-[0_0_14px_3px_rgb(244_119_33/0.55)] sm:-left-10 sm:ml-[0.2rem]"
              />
              {year}
            </h3>
            <ul id={listId} className="flex flex-col gap-3">
              {shown.map((trip, index) => {
                const days = tripDays(trip)
                return (
                  <Reveal as="li" key={trip.id} index={index}>
                    <button
                      type="button"
                      onClick={() => onOpenTrip(trip.id)}
                      className="mw-entry group flex w-full items-center gap-4 rounded-[1.25rem] p-2.5 pr-4 text-left"
                    >
                      <TripPhoto
                        trip={trip}
                        className="relative size-20 shrink-0 rounded-2xl sm:size-24"
                        imageClassName="mt-card-img"
                      />
                      <span className="flex min-w-0 flex-1 flex-col gap-1">
                        <span className="mt-display truncate text-[1.3rem] leading-tight text-[#F4F7FC]">
                          {trip.name}
                        </span>
                        <span className="text-[0.72rem] font-extrabold tracking-[0.16em] text-[#FFD2AD] uppercase">
                          <RouteLine trip={trip} max={3} />
                        </span>
                        <span className="text-sm text-[#9AAAC0]">
                          {formatTripDates(trip)} · {days} {days === 1 ? 'day' : 'days'}
                        </span>
                      </span>
                      <ArrowRightIcon
                        className="size-5 shrink-0 text-[#9AAAC0] transition-transform group-hover:translate-x-1 group-hover:text-[#FFB27A]"
                        strokeWidth="2.2"
                      />
                    </button>
                  </Reveal>
                )
              })}
            </ul>
            {!unfolded && items.length > FOLDED && (
              <button
                type="button"
                aria-expanded={open}
                aria-controls={listId}
                onClick={() => toggle(year)}
                className="inline-flex h-10 items-center gap-2 self-start rounded-full px-4 text-sm font-bold text-[#FFB27A] ring-1 ring-white/10 hover:bg-white/5"
              >
                {open ? 'Show fewer' : `Show ${items.length - FOLDED} more from ${year}`}
                <ChevronDownIcon
                  aria-hidden="true"
                  className={`size-4 transition-transform motion-reduce:transition-none ${open ? 'rotate-180' : ''}`}
                  strokeWidth="2.4"
                />
              </button>
            )}
          </li>
        )
      })}
    </ol>
  )
}

/**
 * The timeline section: completed journeys (of one year when a year is in focus), or a note
 * on how a trip gets here.
 */
export function Timeline({
  trips,
  onOpenTrip,
  year = null,
  onShowAllYears,
}: {
  trips: Trip[]
  onOpenTrip: (tripId: string) => void
  /** The year in focus (picked on the map), or null for every year. */
  year?: string | null
  onShowAllYears?: () => void
}) {
  const shown = year === null ? trips : trips.filter((trip) => trip.endDate.startsWith(year))
  return (
    <section aria-labelledby="world-timeline-title" className="flex flex-col gap-5">
      <Reveal className="flex flex-col gap-2">
        <p className="text-[0.7rem] font-extrabold tracking-[0.3em] text-[#9AAAC0] uppercase">
          Timeline
        </p>
        <h2
          id="world-timeline-title"
          className="mt-display text-[clamp(1.9rem,3.4vw,2.6rem)] leading-none font-medium text-[#F4F7FC]"
        >
          Journeys <span className="mt-italic text-[#FFB27A]">behind you</span>
        </h2>
        {year !== null && (
          <p className="text-sm text-[#9AAAC0]">
            Showing {year} only ·{' '}
            <button
              type="button"
              onClick={onShowAllYears}
              className="font-bold text-[#FFB27A] underline underline-offset-2"
            >
              Show all years
            </button>
          </p>
        )}
      </Reveal>
      {trips.length === 0 ? (
        <p className="mj-glass rounded-[1.5rem] p-6 text-[0.95rem] leading-7 text-[#9AAAC0]">
          No completed trips yet. A trip joins your timeline, and stamps your passport, the day
          after it ends.
        </p>
      ) : (
        <TimelineList trips={shown} onOpenTrip={onOpenTrip} unfolded={year !== null} />
      )}
    </section>
  )
}
