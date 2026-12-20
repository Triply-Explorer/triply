import { ExternalIcon, PinSolidIcon, PlusIcon } from '../../../components/icons.tsx'
import { CountryFlag } from '../../countries/CountryFlag.tsx'
import { CoverPhoto } from '../../dashboard/pageUi.tsx'
import { formatDistance, straightLineMeters } from '../../destinations/distance.ts'
import { useForecast, useGuide } from '../../destinations/media.ts'
import { formatDayMonth, parseDay } from '../tripInsights.ts'
import { useTrips } from '../tripsContext.ts'
import { type Trip, type TripDestination, canEditTrip } from '../types.ts'
import { RouteMap } from '../pages/RouteMap.tsx'
import { useInView } from '../pages/midnightMotion.ts'
import { Reveal, mjPrimary } from '../pages/midnightUi.tsx'
import { chapterDomId, pad } from './journey.ts'
import { ChapterHeader, JourneyEmpty, OutLink } from './journeyUi.tsx'

const weekdayShort = new Intl.DateTimeFormat('en-GB', { weekday: 'short' })

function localTime(timezone: string): string | null {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: timezone,
    }).format(new Date())
  } catch {
    return null
  }
}

/** Weather on the trip's days when the forecast reaches them; otherwise the local time only. */
function CityConditions({
  city,
  trip,
  active,
}: {
  city: TripDestination
  trip: Trip
  active: boolean
}) {
  const forecast = useForecast(active ? city.cityId : null)
  const data = forecast.data
  if (data === null) return null
  const onTrip = data.days.filter((day) => day.date >= trip.startDate && day.date <= trip.endDate)
  const time = localTime(data.timezone)
  return (
    <div className="flex flex-col gap-3">
      {time !== null && (
        <p className="text-sm text-[#9AAAC0]">
          Local time now <span className="font-bold text-[#F4F7FC]">{time}</span> ·{' '}
          {data.timezone.replace(/_/g, ' ')}
        </p>
      )}
      {onTrip.length > 0 ? (
        <ul
          aria-label={`Forecast in ${city.name} during the trip`}
          className="flex flex-wrap gap-2"
        >
          {onTrip.slice(0, 7).map((day) => (
            <li
              key={day.date}
              className="flex flex-col rounded-2xl bg-white/[0.04] px-3.5 py-2.5 ring-1 ring-white/8"
            >
              <span className="text-[0.68rem] font-extrabold tracking-wider text-[#FF9A52] uppercase">
                {weekdayShort.format(parseDay(day.date))} {formatDayMonth(parseDay(day.date))}
              </span>
              <span className="mt-0.5 text-sm font-bold text-[#F4F7FC]">
                {Math.round(day.temperatureMax)}° / {Math.round(day.temperatureMin)}°
              </span>
              <span className="text-xs text-[#9AAAC0]">{day.description}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-[#9AAAC0]/80">
          The forecast covers the next two weeks; the weather for your dates appears here once they
          come into range.
        </p>
      )}
    </div>
  )
}

function CityStory({
  trip,
  city,
  index,
  previous,
}: {
  trip: Trip
  city: TripDestination
  index: number
  previous: TripDestination | undefined
}) {
  const [ref, inView] = useInView<HTMLElement>()
  const guide = useGuide(inView ? city.cityId : null)
  const paragraphs = (guide.data?.text ?? '')
    .split(/\n+/)
    .map((part) => part.trim())
    .filter((part) => part !== '')
    .slice(0, 2)
  const flip = index % 2 === 1

  return (
    <article
      ref={ref}
      aria-labelledby={`journey-city-${city.id}`}
      className="grid items-center gap-8 lg:grid-cols-12 lg:gap-14"
    >
      <Reveal className={`lg:col-span-7 ${flip ? 'lg:order-2' : ''}`}>
        <figure className="mj-zoom-parent relative overflow-hidden rounded-[2rem]">
          <CoverPhoto
            destination={{ id: city.cityId, name: city.name }}
            className="aspect-[4/5] sm:aspect-[16/11]"
            imageClassName="mj-zoom"
          />
          <span className="pointer-events-none absolute top-5 left-5 rounded-full bg-[#080D19]/70 px-3 py-1.5 text-[0.68rem] font-extrabold tracking-[0.24em] text-[#F4F7FC] uppercase backdrop-blur">
            Stop {pad(index + 1)}
          </span>
        </figure>
      </Reveal>

      <Reveal index={1} className={`flex flex-col gap-6 lg:col-span-5 ${flip ? 'lg:order-1' : ''}`}>
        <div className="flex flex-col gap-3">
          <p className="flex items-center gap-2 text-sm font-semibold text-[#C9D3E1]">
            <CountryFlag code={city.countryCode} />
            {city.country} · {city.continent}
          </p>
          <h3
            id={`journey-city-${city.id}`}
            className="jr-display text-[clamp(2.4rem,5vw,4.2rem)] leading-[0.95] font-semibold"
          >
            {city.name}
          </h3>
          {previous !== undefined && (
            <p className="jr-italic text-lg text-[#FFB27A]">
              {formatDistance(straightLineMeters(previous, city))} from {previous.name}
            </p>
          )}
        </div>
        <div className="jr-rule w-24" aria-hidden="true" />
        {guide.data === null && guide.error === null ? (
          <div aria-hidden="true" className="flex flex-col gap-2.5">
            <div className="h-3.5 rounded-full bg-white/6" />
            <div className="h-3.5 w-11/12 rounded-full bg-white/6" />
            <div className="h-3.5 w-3/4 rounded-full bg-white/6" />
          </div>
        ) : paragraphs.length > 0 ? (
          <div className="flex flex-col gap-4 text-[1.02rem] leading-8 text-[#C9D3E1]">
            {paragraphs.map((text, position) => (
              <p
                key={position}
                className={`${position === 0 ? 'jr-dropcap' : ''} ${position === 1 ? 'line-clamp-4' : 'line-clamp-6'}`}
              >
                {text}
              </p>
            ))}
            {guide.data?.sourceUrl != null && (
              <OutLink
                href={guide.data.sourceUrl}
                className="inline-flex items-center gap-1.5 self-start text-xs font-bold text-[#9AAAC0] hover:text-[#FF9A52]"
              >
                {guide.data.source === 'wikipedia' ? 'Read more on Wikipedia' : 'Source'}
                <ExternalIcon className="size-3" />
              </OutLink>
            )}
          </div>
        ) : (
          <p className="text-sm text-[#9AAAC0]">
            No introduction is available for {city.name} yet.
          </p>
        )}
        <CityConditions city={city} trip={trip} active={inView} />
      </Reveal>
    </article>
  )
}

/** Chapter I: one scene per stop, in route order, then the whole route drawn as a map. */
export function JourneyChapter({ trip }: { trip: Trip }) {
  const trips = useTrips()
  const stops = trip.destinations
  return (
    <section
      id={chapterDomId('journey')}
      aria-labelledby={`${chapterDomId('journey')}-title`}
      className="jr-chapter"
    >
      <ChapterHeader
        id="journey"
        title={
          stops.length === 0 ? (
            'Where does the story begin?'
          ) : (
            <>
              The road through <span className="jr-italic text-[#FFB27A]">{stops.length}</span>{' '}
              {stops.length === 1 ? 'city' : 'cities'}
            </>
          )
        }
        lede={
          stops.length === 0
            ? undefined
            : 'Every stop of your route, in the order you will reach it: what the city is, how far it is from the last one and what the sky promises.'
        }
      />
      {stops.length === 0 ? (
        <JourneyEmpty
          icon={<PinSolidIcon />}
          title="No cities yet"
          action={
            canEditTrip(trip) ? (
              <button
                type="button"
                onClick={() => trips.openPlanner({ kind: 'view', tripId: trip.id })}
                className={`${mjPrimary} mt-2`}
              >
                <PlusIcon className="size-4" strokeWidth="2.6" />
                Add a city
              </button>
            ) : undefined
          }
        >
          {canEditTrip(trip)
            ? 'Add the cities you want to visit. Each one becomes a chapter of this journey, with its story, its places and its food.'
            : 'The route has no cities yet. As soon as the trip owner or an editor adds one, its chapter appears here.'}
        </JourneyEmpty>
      ) : (
        <div className="flex flex-col gap-24 sm:gap-32">
          {stops.map((city, index) => (
            <CityStory
              key={city.id}
              trip={trip}
              city={city}
              index={index}
              previous={stops[index - 1]}
            />
          ))}
          {stops.length > 1 && (
            <Reveal>
              <p className="mb-5 text-[0.7rem] font-extrabold tracking-[0.3em] text-[#9AAAC0] uppercase">
                The whole route
              </p>
              <RouteMap trip={trip} />
            </Reveal>
          )}
        </div>
      )}
    </section>
  )
}
