import {
  type ReactNode,
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from 'react'
import { ArrowRightIcon, PlusIcon } from '../../components/icons.tsx'
import { useAuth } from '../auth/authContext.ts'
import type { CountryOption } from '../destinations/types.ts'
import { usePassport } from '../passport/passportContext.ts'
import { useTrips } from '../trips/tripsContext.ts'
import { type Trip, formatTripDates, tripStatus } from '../trips/types.ts'
import { tripDays } from '../trips/tripInsights.ts'
import {
  MidnightShell,
  PlaneGlyph,
  Reveal,
  mjGlassButton,
  mjPrimary,
} from '../trips/pages/midnightUi.tsx'
import { usePageIntro } from '../trips/pages/midnightMotion.ts'
import { RouteLine, TripPhoto } from '../trips/pages/TripCard.tsx'
import '../trips/pages/myTrips.css'
import { readRoadTripRecord } from '../games/roadTripRecord.ts'
import { CountryPanel } from './CountryPanel.tsx'
import { DescentToEarth } from './DescentToEarth.tsx'
import { PassportMilestones } from './Milestones.tsx'
import { PassportBook } from './PassportBook.tsx'
import { type MapCity, type MapRoute, WorldMap } from './WorldMap.tsx'
import './myWorld.css'

/**
 * The map's frame. On a wide screen its height follows its width (47% of the column, via the
 * container query unit of the wrapper) and is capped by the window, so a short window lowers
 * the map instead of narrowing it; the map itself fills any frame without stretching.
 */
const MAP_FRAME =
  'aspect-[4/5] rounded-[1.75rem] sm:aspect-[16/10] sm:rounded-[2rem] lg:aspect-auto lg:h-[min(47cqw,calc(100svh-7.5rem))] lg:min-h-[26rem]'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "14 Jul 2019" from a calendar date. */
function readableDate(value: string): string {
  const [year, month, day] = value.split('-')
  return `${Number(day)} ${MONTHS[Number(month) - 1] ?? ''} ${year}`
}

const plural = (n: number, one: string, many: string) =>
  `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`

/** Completed trips, newest first, under the year they ended. */
function Timeline({ trips, onOpenTrip }: { trips: Trip[]; onOpenTrip: (tripId: string) => void }) {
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
      {[...years].map(([year, items]) => (
        <li key={year} className="flex flex-col gap-5">
          <p className="mt-display relative text-[2rem] leading-none font-light text-[#FFB27A]">
            <span
              aria-hidden="true"
              className="absolute top-1/2 -left-7 size-3 -translate-y-1/2 rounded-full bg-[#F47721] shadow-[0_0_14px_3px_rgb(244_119_33/0.55)] sm:-left-10 sm:ml-[0.2rem]"
            />
            {year}
          </p>
          <ul className="flex flex-col gap-3">
            {items.map((trip, index) => (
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
                      {formatTripDates(trip)} · {tripDays(trip)}{' '}
                      {tripDays(trip) === 1 ? 'day' : 'days'}
                    </span>
                  </span>
                  <ArrowRightIcon
                    className="size-5 shrink-0 text-[#9AAAC0] transition-transform group-hover:translate-x-1 group-hover:text-[#FFB27A]"
                    strokeWidth="2.2"
                  />
                </button>
              </Reveal>
            ))}
          </ul>
        </li>
      ))}
    </ol>
  )
}

/**
 * My World: where the user has been, looking back (My Trips looks ahead). The passport comes
 * first (stamps by hand and from finished trips, GET /users/me/passport), then the scratch
 * map, the timeline of finished trips and the badges (travel, and Pit Stop's game record).
 * Every figure can be traced back to a stamp, a trip or a game round.
 */
export function MyWorldPage({
  countries,
  onOpenTrip,
  onPlanTrip,
}: {
  countries: CountryOption[]
  onOpenTrip: (tripId: string) => void
  onPlanTrip: () => void
}) {
  const { status, openDialog } = useAuth()
  const passport = usePassport()
  const trips = useTrips()
  const [picked, setPicked] = useState<{ code: string; name: string; cityId?: string } | null>(null)
  const selected = picked?.code ?? null
  const mapRef = useRef<HTMLDivElement>(null)
  const stamps = passport.passport?.stamps ?? null
  // Stamps of finished trips follow the trips: read the passport again on every visit.
  const refreshPassport = useEffectEvent(() => {
    if (status === 'signed-in') passport.retry()
  })
  useEffect(() => refreshPassport(), [])
  // Pit Stop's record (this browser), for its badges.
  const [game] = useState(readRoadTripRecord)

  // Descent to Earth: plays on every entry of the page (each one mounts it). The scene waits
  // among the stars until the map has its data (the atlas is mounted once the passport and
  // the trips are in, and the map reports when its country shapes are drawn); rerenders,
  // stamps, panels and dialogs later on never start it again.
  const [mapReady, setMapReady] = useState(false)
  const onMapReady = useCallback(() => setMapReady(true), [])
  const entrance = usePageIntro(
    mapReady,
    { full: 3700, lite: 3500 },
    status === 'signed-out' || passport.error !== null || trips.error !== null,
  )
  const intro = entrance.intro
  const awakening = entrance.active

  const pickOnMap = (code: string | null, name: string, cityId?: string) =>
    setPicked(code === null ? null : { code, name, cityId })
  /** A stamp picked in the passport opens its page on the map, brought into view. */
  const pickInPassport = (code: string | null) => {
    if (code === null) return setPicked(null)
    const stamp = stamps?.find((item) => item.countryCode === code)
    setPicked({ code, name: stamp?.country ?? code })
    mapRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  const stats = passport.passport?.stats ?? null

  const completed = useMemo(
    () =>
      (trips.items ?? [])
        .filter((trip) => tripStatus(trip) === 'completed')
        .sort((a, b) => b.endDate.localeCompare(a.endDate)),
    [trips.items],
  )

  const cities = useMemo<MapCity[]>(() => {
    const byId = new Map<string, MapCity>()
    for (const trip of completed) {
      for (const stop of trip.destinations) {
        const city = byId.get(stop.cityId)
        if (city === undefined) {
          byId.set(stop.cityId, {
            id: stop.cityId,
            name: stop.name,
            country: stop.country,
            countryCode: stop.countryCode,
            latitude: stop.latitude,
            longitude: stop.longitude,
            trips: [trip.name],
          })
        } else if (!city.trips.includes(trip.name)) city.trips.push(trip.name)
      }
    }
    return [...byId.values()]
  }, [completed])

  // Your travel footprint: the way of each completed trip through its own cities.
  const routes = useMemo<MapRoute[]>(
    () =>
      completed
        .filter((trip) => new Set(trip.destinations.map((stop) => stop.cityId)).size > 1)
        .map((trip) => ({
          id: trip.id,
          trip: trip.name,
          stops: trip.destinations.map((stop) => ({
            cityId: stop.cityId,
            latitude: stop.latitude,
            longitude: stop.longitude,
          })),
        })),
    [completed],
  )

  const stampedLines = useMemo(
    () =>
      new Map(
        (stamps ?? []).map((stamp) => [
          stamp.countryCode,
          stamp.firstVisitedOn === null
            ? 'In your passport'
            : `First visited ${readableDate(stamp.firstVisitedOn)}`,
        ]),
      ),
    [stamps],
  )

  const loading =
    status === 'checking' ||
    (status === 'signed-in' &&
      (stamps === null || trips.items === null) &&
      passport.error === null &&
      trips.error === null)
  const blank = stamps !== null && stamps.length === 0 && completed.length === 0

  let lead: ReactNode = null
  let atlas: ReactNode = null
  let body: ReactNode
  if (status === 'signed-out') {
    body = (
      <section className="mt-blank mt-rise relative isolate overflow-hidden rounded-[2rem] px-6 py-16 sm:px-14 sm:py-24">
        <PlaneGlyph className="mt-plane absolute top-[18%] right-[12%] size-9 text-[#FF9A52]" />
        <div className="flex max-w-xl flex-col items-start gap-5">
          <h2 className="mt-display text-[clamp(2.2rem,5vw,3.6rem)] leading-[1] font-medium text-[#F4F7FC]">
            Your world, <span className="mt-italic text-[#FFB27A]">stamped</span>
          </h2>
          <p className="max-w-md text-base leading-7 text-[#C9D3E1] sm:text-lg">
            Sign in to collect a stamp for every country you visit and see your journeys on one map.
          </p>
          <button
            type="button"
            onClick={() => openDialog('sign-in', 'Sign in to open your world.')}
            className={mjPrimary}
          >
            Sign in
          </button>
        </div>
      </section>
    )
  } else if (loading) {
    atlas = (
      <div className="@container">
        <div
          aria-hidden="true"
          className={`${MAP_FRAME} bg-white/[0.04] motion-safe:animate-pulse`}
        />
      </div>
    )
    body = <div aria-hidden="true" className="h-64 rounded-[1.5rem] bg-white/[0.04]" />
  } else {
    atlas = (
      <section
        ref={mapRef}
        aria-labelledby="world-map-title"
        className={`flex scroll-mt-24 flex-col gap-3 ${intro ? '' : 'mt-rise'} ${
          entrance.lite ? 'mw-lite' : ''
        } ${awakening ? 'mw-awakening' : ''} ${mapReady ? 'mw-awakening-ready' : ''}`}
        style={intro ? { ['--mw-t0' as string]: '1800ms' } : { animationDelay: '80ms' }}
      >
        <div className="flex flex-col gap-2">
          <p className="text-[0.7rem] font-extrabold tracking-[0.3em] text-[#9AAAC0] uppercase">
            Scratch map
          </p>
          <h2
            id="world-map-title"
            className="mt-display text-[clamp(1.9rem,3.4vw,2.6rem)] leading-none font-medium text-[#F4F7FC]"
          >
            Your world, <span className="mt-italic text-[#FFB27A]">uncovered</span>
          </h2>
        </div>
        <div className="lg:relative">
          <div className="@container relative">
            <WorldMap
              stamped={stampedLines}
              cities={cities}
              routes={routes}
              selected={selected}
              selectedCity={picked?.cityId ?? null}
              onSelect={pickOnMap}
              awakening={awakening}
              onReady={onMapReady}
              className={MAP_FRAME}
            />
            <div className="mw-intro-late pointer-events-none absolute bottom-3 left-3 flex flex-col items-start gap-1.5 sm:bottom-5 sm:left-5 sm:flex-row">
              <span className="mw-stat inline-flex h-8 items-center gap-2 rounded-full px-3 text-[0.7rem] font-bold text-white/90">
                <span
                  aria-hidden="true"
                  className="size-2.5 rounded-sm bg-[#F47721] shadow-[0_0_8px_1px_rgb(244_119_33/0.7)]"
                />
                Stamped country
              </span>
              <span className="mw-stat inline-flex h-8 items-center gap-2 rounded-full px-3 text-[0.7rem] font-bold text-white/90">
                <span
                  aria-hidden="true"
                  className="size-2 rounded-full bg-[#FFD2AD] shadow-[0_0_8px_2px_rgb(255_154_82/0.7)]"
                />
                City from a completed trip
              </span>
              {routes.length > 0 && (
                <span className="mw-stat inline-flex h-8 items-center gap-2 rounded-full px-3 text-[0.7rem] font-bold text-white/90">
                  <svg aria-hidden="true" viewBox="0 0 18 4" className="h-1 w-4.5">
                    <path
                      d="M1 2H17"
                      stroke="#FFB27A"
                      strokeWidth="2"
                      strokeDasharray="3 2.5"
                      strokeLinecap="round"
                    />
                  </svg>
                  Route of a completed trip
                </span>
              )}
            </div>
            {blank && picked === null && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
                <div className="mw-panel pointer-events-auto flex max-w-md flex-col items-center gap-3 rounded-[1.5rem] px-6 py-6 text-center">
                  <p className="mt-display text-2xl text-white">Your map is still blank</p>
                  <p className="text-sm leading-6 text-white/75">
                    Click a country you have been to, or finish a trip: they light up here.
                  </p>
                  <div className="flex flex-wrap justify-center gap-2 pt-1">
                    <a href="#world-passport-country" className={`${mjPrimary} h-11`}>
                      Add a stamp
                    </a>
                    <button type="button" onClick={onPlanTrip} className={`${mjGlassButton} h-11`}>
                      <PlusIcon className="size-4" strokeWidth="2.6" />
                      Plan a trip
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
          {picked !== null && (
            <CountryPanel
              key={`${picked.code}-${picked.cityId ?? ''}`}
              code={picked.code}
              name={picked.name}
              cityId={picked.cityId ?? null}
              countries={countries}
              completed={completed}
              onOpenTrip={onOpenTrip}
              onClose={() => setPicked(null)}
              className="mt-3 lg:absolute lg:top-5 lg:right-5 lg:mt-0 lg:max-h-[calc(100%-2.5rem)] lg:w-[23rem] lg:overflow-y-auto"
            />
          )}
        </div>
        {(passport.error !== null || trips.error !== null) && (
          <p role="alert" className="text-sm text-rose-300">
            {passport.error !== null ? 'Your passport could not be loaded. ' : ''}
            {trips.error !== null ? 'Your trips could not be loaded. ' : ''}
            <button
              type="button"
              onClick={() => {
                if (passport.error !== null) passport.retry()
                if (trips.error !== null) trips.retry()
              }}
              className="font-bold text-[#FFB27A] underline underline-offset-2"
            >
              Try again
            </button>
          </p>
        )}
      </section>
    )
    lead = (
      <>
        <header className="mt-rise flex flex-col gap-3">
          <p className="text-[0.7rem] font-extrabold tracking-[0.3em] text-[#9AAAC0] uppercase">
            My World
          </p>
          <h2 className="mt-display text-[clamp(2.3rem,5vw,3.8rem)] leading-[0.98] font-medium text-[#F4F7FC]">
            Everywhere you have <span className="mt-italic text-[#FFB27A]">been</span>
          </h2>
          {stats !== null && trips.items !== null && (
            <p className="text-base text-[#C9D3E1] sm:text-lg">
              {[
                plural(stats.countries, 'country', 'countries'),
                plural(cities.length, 'city', 'cities'),
                plural(stats.continents, 'continent', 'continents'),
                plural(completed.length, 'journey', 'journeys'),
              ].join(' · ')}
            </p>
          )}
        </header>
        <Reveal>
          <PassportBook countries={countries} selected={selected} onSelect={pickInPassport} />
        </Reveal>
      </>
    )
    body = (
      <>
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
          </Reveal>
          {completed.length === 0 ? (
            <p className="mj-glass rounded-[1.5rem] p-6 text-[0.95rem] leading-7 text-[#9AAAC0]">
              No completed trips yet. A trip joins your timeline, and stamps your passport, the day
              after it ends.
            </p>
          ) : (
            <Timeline trips={completed} onOpenTrip={onOpenTrip} />
          )}
        </section>

        {stats !== null && trips.items !== null && (
          <PassportMilestones
            counts={{
              countries: stats.countries,
              cities: cities.length,
              continents: stats.continents,
              journeys: completed.length,
            }}
            game={game}
          />
        )}
      </>
    )
  }

  return (
    <MidnightShell label="My World" className="sky">
      {entrance.active && (
        <DescentToEarth go={entrance.playing} lite={entrance.lite} onSkip={entrance.skip} />
      )}
      <h1 id="dashboard-world-title" tabIndex={-1} className="sr-only">
        My World
      </h1>
      {/* The same column as the floating navigation bar (Navbar: px-3 sm:px-4, 78rem). */}
      <div className="relative px-3 pt-24 pb-28 sm:px-4 sm:pt-28">
        <div className="mx-auto flex w-full max-w-[78rem] flex-col gap-14 sm:gap-20">
          {lead}
          {atlas}
          {body}
        </div>
      </div>
    </MidnightShell>
  )
}
