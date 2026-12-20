import { useEffect, useEffectEvent, useState } from 'react'
import { CalendarIcon, RouteIcon } from '../../../components/icons.tsx'
import { useAuth } from '../../auth/authContext.ts'
import { useForecast } from '../../destinations/media.ts'
import { type TripStop, fetchTripPlan } from '../planApi.ts'
import { formatDayMonth, formatWeekday, isoDay, tripCountdown, tripDates } from '../tripInsights.ts'
import { type Trip, today } from '../types.ts'
import { RouteMap } from '../pages/RouteMap.tsx'
import { useInView } from '../pages/midnightMotion.ts'
import { Reveal, mjPrimary } from '../pages/midnightUi.tsx'
import { chapterDomId, pad, plural } from './journey.ts'
import { ChapterHeader, JourneyEmpty } from './journeyUi.tsx'

/** The stops of each day (api-contract §7.6), by date; empty until loaded or on an error. */
function useDayStops(tripId: string, enabled: boolean, version: number): Map<string, TripStop[]> {
  const { status, withToken } = useAuth()
  const [result, setResult] = useState<{ key: string; days: Map<string, TripStop[]> } | null>(null)
  const key = `${tripId}#${version}`
  const load = useEffectEvent((signal: AbortSignal) =>
    withToken((token) => fetchTripPlan(token, tripId, signal)),
  )
  useEffect(() => {
    if (!enabled || status !== 'signed-in') return
    const controller = new AbortController()
    load(controller.signal).then(
      (plan) => setResult({ key, days: new Map(plan.days.map((day) => [day.date, day.stops])) }),
      () => {
        // The calendar still shows the days; the planner reports the error itself.
      },
    )
    return () => controller.abort()
  }, [key, enabled, status])
  return result?.key === key ? result.days : new Map<string, TripStop[]>()
}

/**
 * Chapter III: the trip's real calendar, day by day: each day's date, its planned stops, and
 * the forecast when it is in range (first city). "Open day-by-day plan" opens the planner,
 * where stops, notes, photos, people and the share link are managed.
 */
export function ItineraryChapter({
  trip,
  onOpenPlan,
  planVersion,
}: {
  trip: Trip
  onOpenPlan: () => void
  /** Changes when the planner closes, so the stops are read again. */
  planVersion: number
}) {
  const dates = tripDates(trip)
  const now = today()
  const first = trip.destinations[0]
  const [ref, inView] = useInView<HTMLDivElement>()
  const forecast = useForecast(inView && first !== undefined ? first.cityId : null)
  const weather = new Map((forecast.data?.days ?? []).map((day) => [day.date, day]))
  const stopsByDay = useDayStops(trip.id, inView, planVersion)
  const canEdit = trip.role !== 'viewer'

  return (
    <section
      id={chapterDomId('itinerary')}
      aria-labelledby={`${chapterDomId('itinerary')}-title`}
      className="jr-chapter"
    >
      <ChapterHeader
        id="itinerary"
        title={
          <>
            <span className="jr-italic text-[#FFB27A]">{dates.length}</span>{' '}
            {plural(dates.length, 'day', 'days')} on the road
          </>
        }
        lede={`${tripCountdown(trip)}. Your days in order, with the weather once it can be forecast.`}
        aside={
          <button type="button" onClick={onOpenPlan} className={mjPrimary}>
            <RouteIcon className="size-4" />
            Open day-by-day plan
          </button>
        }
      />

      <div ref={ref} className="grid gap-10 lg:grid-cols-12 lg:gap-14">
        <ol className="relative flex flex-col lg:col-span-7">
          <span
            aria-hidden="true"
            className="absolute top-3 bottom-3 left-[1.35rem] w-px bg-gradient-to-b from-[#F47721]/70 via-white/12 to-transparent"
          />
          {dates.map((date, index) => {
            const iso = isoDay(date)
            const isToday = iso === now
            const isPast = iso < now
            const day = weather.get(iso)
            const stops = stopsByDay.get(iso) ?? []
            return (
              <Reveal
                as="li"
                key={iso}
                index={index % 5}
                className="relative flex gap-5 pb-8 last:pb-0"
              >
                <span
                  className={`relative z-10 flex size-11 shrink-0 items-center justify-center rounded-full text-xs font-extrabold tabular-nums ${
                    isToday
                      ? 'mj-ping bg-[#F47721] text-white shadow-[0_0_30px_-4px_#F47721]'
                      : isPast
                        ? 'bg-[#17243A] text-[#9AAAC0] ring-1 ring-white/10'
                        : 'bg-[#080D19] text-[#F4F7FC] ring-2 ring-[#F47721]/50'
                  }`}
                >
                  {pad(index + 1)}
                </span>
                <div className={`flex min-w-0 flex-1 flex-col gap-3 ${isPast ? 'opacity-60' : ''}`}>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                    <p className="jr-display text-[1.65rem] leading-tight font-semibold">
                      {formatWeekday(date)}
                      <span className="ml-2 text-base font-normal text-[#9AAAC0]">
                        {formatDayMonth(date)}
                      </span>
                    </p>
                    {day !== undefined && first !== undefined && (
                      <p className="text-sm text-[#C9D3E1]">
                        {first.name} · {Math.round(day.temperatureMax)}° /{' '}
                        {Math.round(day.temperatureMin)}° · {day.description}
                      </p>
                    )}
                  </div>
                  {stops.length > 0 ? (
                    <ul className="flex flex-col gap-1.5 rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3 text-sm text-[#F4F7FC]">
                      {stops.map((stop) => (
                        <li key={stop.id} className="flex gap-3">
                          <span className="w-12 shrink-0 text-[#FF9A52] tabular-nums">
                            {stop.startTime ?? '·'}
                          </span>
                          <span className="min-w-0">
                            <span className="font-semibold">{stop.name}</span>
                            {stop.address !== null && (
                              <span className="block truncate text-xs text-[#9AAAC0]">
                                {stop.address}
                              </span>
                            )}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="rounded-2xl border border-dashed border-white/10 px-4 py-3 text-sm text-[#9AAAC0]">
                      {isToday ? 'Today. ' : ''}
                      No plan for this day yet.
                      {canEdit && (
                        <>
                          {' '}
                          <button
                            type="button"
                            onClick={onOpenPlan}
                            className="font-bold text-[#FF9A52] underline-offset-4 hover:underline"
                          >
                            Add a stop
                          </button>
                        </>
                      )}
                    </p>
                  )}
                </div>
              </Reveal>
            )
          })}
        </ol>

        <div className="lg:col-span-5">
          <div className="lg:sticky lg:top-28">
            {trip.destinations.length > 0 ? (
              <Reveal>
                <RouteMap trip={trip} />
              </Reveal>
            ) : (
              <JourneyEmpty icon={<CalendarIcon />} title="No route to map yet">
                Add cities to see your route beside the calendar.
              </JourneyEmpty>
            )}
          </div>
        </div>
      </div>
    </section>
  )
}
