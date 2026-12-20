import { CalendarIcon } from '../../../components/icons.tsx'
import { useForecast } from '../../destinations/media.ts'
import { formatDayMonth, formatWeekday, isoDay, tripCountdown, tripDates } from '../tripInsights.ts'
import { type Trip, today } from '../types.ts'
import { RouteMap } from '../pages/RouteMap.tsx'
import { useInView } from '../pages/midnightMotion.ts'
import { Reveal } from '../pages/midnightUi.tsx'
import { chapterDomId, pad, plural } from './journey.ts'
import { ChapterHeader, JourneyEmpty } from './journeyUi.tsx'

/**
 * Chapter III: the trip's real calendar, day by day. The Trip API stores no day plans and no
 * dates per city yet, so a day shows its date, the forecast when it is in range (first stop)
 * and an honest empty plan.
 */
export function ItineraryChapter({ trip }: { trip: Trip }) {
  const dates = tripDates(trip)
  const now = today()
  const first = trip.destinations[0]
  const [ref, inView] = useInView<HTMLDivElement>()
  const forecast = useForecast(inView && first !== undefined ? first.cityId : null)
  const weather = new Map((forecast.data?.days ?? []).map((day) => [day.date, day]))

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
                  <p className="rounded-2xl border border-dashed border-white/10 px-4 py-3 text-sm text-[#9AAAC0]">
                    {isToday ? 'Today. ' : ''}
                    No plan for this day yet. Saving places to a day is coming in the next TRIPLY
                    update.
                  </p>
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
