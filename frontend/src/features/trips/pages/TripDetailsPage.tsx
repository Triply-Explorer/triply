import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import {
  ArrowLeftIcon,
  CalendarIcon,
  CloseIcon,
  CoffeeIcon,
  ExternalIcon,
  ForkKnifeIcon,
  GlobeIcon,
  LandmarkIcon,
  MapIcon,
  MuseumIcon,
  PinSolidIcon,
  PlusIcon,
  SparklesIcon,
  UserIcon,
} from '../../../components/icons.tsx'
import { toApiError } from '../../../lib/api/client.ts'
import { initialsOf, useAuth } from '../../auth/authContext.ts'
import { CountryFlag } from '../../countries/CountryFlag.tsx'
import { CoverPhoto } from '../../dashboard/pageUi.tsx'
import { formatDistance } from '../../destinations/distance.ts'
import { type PlaceCategory, useGuide, usePlaces } from '../../destinations/media.ts'
import { describeTripError } from '../api.ts'
import { CitySearch } from '../TripDialog.tsx'
import {
  STATUS_LABEL,
  type TripLeg,
  flightSearchUrl,
  formatDayMonth,
  formatWeekday,
  isoDay,
  parseDay,
  tripCountdown,
  tripDates,
  tripDays,
  tripLegs,
  tripReport,
} from '../tripInsights.ts'
import { useTrips } from '../tripsContext.ts'
import { MAX_TRIP_CITIES, type Trip, formatTripDates, today, tripStatus } from '../types.ts'
import { RouteMap } from './RouteMap.tsx'
import { ShareTripButton } from './TripCard.tsx'
import { delay, tripCoverTransition, useCountUp, useInView } from './midnightMotion.ts'
import {
  MidnightContainer,
  MidnightShell,
  MjEyebrow,
  MjHeading,
  MjNotice,
  MjSoon,
  PlaneGlyph,
  Reveal,
  StatCard,
  mjGlassButton,
  mjPrimary,
  mjSmallGlassButton,
} from './midnightUi.tsx'

/*
 * The trip details page in the TRIPLY "Midnight Journey" look: a cinematic hero over the
 * first city's photo, then six sections as tabs. Every figure comes from the trip as the
 * Trip API returns it (name, dates, cities); features the service does not offer yet
 * (day plans, flight bookings, invitations) are labelled "Soon", never simulated.
 */

const SECTIONS = [
  { id: 'overview', label: 'Overview' },
  { id: 'itinerary', label: 'Itinerary' },
  { id: 'places', label: 'Places' },
  { id: 'flights', label: 'Flights' },
  { id: 'collaborators', label: 'Collaborators' },
  { id: 'report', label: 'Travel Report' },
] as const
type SectionId = (typeof SECTIONS)[number]['id']

const plural = (count: number, one: string, many: string) => (count === 1 ? one : many)
const pad = (value: number) => String(value).padStart(2, '0')

/** Days already reached (today included) out of the trip's days. */
function tripProgress(trip: Trip): { elapsed: number; total: number; ratio: number } {
  const dates = tripDates(trip)
  const status = tripStatus(trip)
  const now = today()
  const elapsed =
    status === 'completed'
      ? dates.length
      : status === 'upcoming'
        ? 0
        : dates.findIndex((date) => isoDay(date) === now) + 1
  return { elapsed, total: dates.length, ratio: dates.length === 0 ? 0 : elapsed / dates.length }
}

// ---- Hero ----------------------------------------------------------------------------------

function Hero({ trip, onBack }: { trip: Trip; onBack: () => void }) {
  const trips = useTrips()
  const first = trip.destinations[0]
  const days = tripDays(trip)
  const status = tripStatus(trip)
  const year = parseDay(trip.startDate).getFullYear()

  return (
    <header
      className="relative isolate h-[min(92svh,58rem)] min-h-[38rem] overflow-hidden"
      style={tripCoverTransition(trip.id)}
    >
      <CoverPhoto
        destination={first === undefined ? null : { id: first.cityId, name: first.name }}
        className="absolute! inset-0 bg-[#111C30]! bg-none!"
        imageClassName="mj-kenburns"
      >
        {/* Cinematic grade: dark from below and above, a vignette and a warm glow. */}
        <div className="absolute inset-0 bg-[linear-gradient(to_top,#080D19_0%,rgb(8_13_25/0.9)_26%,rgb(8_13_25/0.5)_60%,rgb(8_13_25/0.78)_100%)]" />
        <div className="absolute inset-0 bg-[radial-gradient(110%_95%_at_12%_78%,rgb(8_13_25/0.82),transparent_62%)]" />
        <div className="absolute -bottom-40 -left-40 size-[36rem] rounded-full bg-[#F47721]/14 blur-[110px]" />
      </CoverPhoto>

      <div className="relative z-10 mx-auto flex h-full w-full max-w-[76rem] flex-col px-4 pt-[6.25rem] pb-16 sm:px-8 sm:pb-20 lg:px-12">
        <button
          type="button"
          onClick={onBack}
          className={`${mjSmallGlassButton} mj-rise self-start`}
          style={delay(80)}
        >
          <ArrowLeftIcon className="size-4" strokeWidth="2.4" />
          All trips
        </button>

        <div className="mt-auto flex max-w-4xl flex-col gap-5">
          <div className="mj-rise flex flex-wrap items-center gap-3" style={delay(160)}>
            <MjEyebrow>A TRIPLY journey · {year}</MjEyebrow>
          </div>
          <div className="mj-rise flex flex-wrap items-center gap-2.5" style={delay(240)}>
            <span
              className={`inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-extrabold tracking-wide ${
                status === 'ongoing'
                  ? 'bg-[#F47721] text-white shadow-[0_0_24px_-4px_#F47721]'
                  : 'mj-btn-glass text-[#F4F7FC]'
              }`}
            >
              <span
                aria-hidden="true"
                className={`size-1.5 rounded-full ${
                  status === 'ongoing'
                    ? 'mj-ping bg-white text-white'
                    : status === 'upcoming'
                      ? 'bg-[#FF9A52]'
                      : 'bg-[#9AAAC0]'
                }`}
              />
              {STATUS_LABEL[status]}
            </span>
            <span className="text-sm font-semibold text-[#F4F7FC]/80">{tripCountdown(trip)}</span>
          </div>

          <h1
            id="dashboard-trips-title"
            tabIndex={-1}
            className="mj-rise text-[clamp(2.6rem,8.2vw,6.4rem)] leading-[0.94] font-extrabold tracking-[-0.045em] break-words text-[#F4F7FC] outline-none [text-shadow:0_10px_40px_rgb(0_0_0/0.35)]"
            style={delay(320)}
          >
            {trip.name}
          </h1>

          <div
            aria-hidden="true"
            className="mj-line-grow h-px w-40 bg-gradient-to-r from-[#F47721] to-transparent"
            style={delay(520)}
          />

          <dl
            className="mj-rise flex flex-wrap gap-x-8 gap-y-3 text-[0.95rem] text-[#F4F7FC]/90"
            style={delay(440)}
          >
            <div className="flex items-center gap-2">
              <dt className="sr-only">Dates</dt>
              <CalendarIcon className="size-4 text-[#FF9A52]" strokeWidth="2.2" />
              <dd className="font-semibold">{formatTripDates(trip)}</dd>
            </div>
            <div className="flex items-center gap-2">
              <dt className="sr-only">Duration</dt>
              <SparklesIcon className="size-4 text-[#FF9A52]" />
              <dd className="font-semibold">
                {days} {plural(days, 'day', 'days')} · {days - 1}{' '}
                {plural(days - 1, 'night', 'nights')}
              </dd>
            </div>
            {trip.destinations.length > 0 && (
              <div className="flex min-w-0 items-center gap-2">
                <dt className="sr-only">Route</dt>
                <PinSolidIcon className="size-4 shrink-0 text-[#FF9A52]" />
                <dd className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 font-semibold">
                  {trip.destinations.map((city, index) => (
                    <span key={city.id} className="flex items-center gap-2">
                      {index > 0 && <PlaneGlyph className="size-3.5 opacity-80" />}
                      {city.name}
                    </span>
                  ))}
                </dd>
              </div>
            )}
          </dl>

          <div className="mj-rise mt-2 flex flex-wrap gap-2.5" style={delay(560)}>
            <button
              type="button"
              onClick={() => trips.openPlanner({ kind: 'view', tripId: trip.id })}
              className={mjPrimary}
            >
              Edit trip
            </button>
            <ShareTripButton trip={trip} className={mjGlassButton} />
          </div>
        </div>
      </div>

      <div
        aria-hidden="true"
        className="absolute bottom-6 left-1/2 z-10 hidden h-10 w-px -translate-x-1/2 overflow-hidden bg-white/10 md:block"
      >
        <span className="mj-scroll-cue block h-1/2 w-full bg-gradient-to-b from-transparent to-[#F47721]" />
      </div>
    </header>
  )
}

// ---- Tabs ----------------------------------------------------------------------------------

function TripTabs({
  tabsId,
  section,
  onChange,
}: {
  tabsId: string
  section: SectionId
  onChange: (next: SectionId) => void
}) {
  const listRef = useRef<HTMLDivElement>(null)
  const [indicator, setIndicator] = useState<{ left: number; width: number } | null>(null)

  // The glass pill glides to the active tab; the list scrolls so the tab is visible.
  useLayoutEffect(() => {
    const list = listRef.current
    if (list === null) return
    const measure = () => {
      const tab = list.querySelector<HTMLElement>(`[data-tab="${section}"]`)
      if (tab === null) return
      setIndicator({ left: tab.offsetLeft, width: tab.offsetWidth })
      const target = tab.offsetLeft - (list.clientWidth - tab.offsetWidth) / 2
      list.scrollTo({ left: Math.max(0, target), behavior: 'smooth' })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(list)
    return () => observer.disconnect()
  }, [section])

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const index = SECTIONS.findIndex((item) => item.id === section)
    let next: number
    if (event.key === 'ArrowRight') next = (index + 1) % SECTIONS.length
    else if (event.key === 'ArrowLeft') next = (index - 1 + SECTIONS.length) % SECTIONS.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = SECTIONS.length - 1
    else return
    event.preventDefault()
    const item = SECTIONS[next]
    if (item === undefined) return
    onChange(item.id)
    document.getElementById(`${tabsId}-${item.id}`)?.focus()
  }

  return (
    <div className="sticky top-[5.25rem] z-20 -mx-1 mb-12">
      <div className="mj-glass-strong rounded-full p-1.5">
        <div
          ref={listRef}
          role="tablist"
          aria-label="Trip sections"
          onKeyDown={onKeyDown}
          className="no-scrollbar relative flex overflow-x-auto"
        >
          {indicator !== null && (
            <span
              aria-hidden="true"
              className="mj-tab-indicator absolute inset-y-0 left-0 rounded-full bg-white/[0.09] shadow-[inset_0_1px_0_rgb(255_255_255/0.12)] ring-1 ring-white/12"
              style={{ width: indicator.width, transform: `translateX(${indicator.left}px)` }}
            >
              <span className="absolute bottom-1 left-1/2 h-[3px] w-6 -translate-x-1/2 rounded-full bg-[#F47721] shadow-[0_0_14px_2px_rgb(244_119_33/0.7)]" />
            </span>
          )}
          {SECTIONS.map((item) => {
            const active = section === item.id
            return (
              <button
                key={item.id}
                id={`${tabsId}-${item.id}`}
                data-tab={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                aria-controls={`${tabsId}-panel`}
                tabIndex={active ? 0 : -1}
                onClick={() => onChange(item.id)}
                className={`relative z-10 h-11 shrink-0 rounded-full px-4 text-[0.92rem] font-bold whitespace-nowrap transition-colors duration-300 sm:px-5 ${
                  active ? 'text-[#F4F7FC]' : 'text-[#9AAAC0] hover:text-[#F4F7FC]'
                }`}
              >
                {item.label}
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}

// ---- Overview ------------------------------------------------------------------------------

function CityGuide({ trip }: { trip: Trip }) {
  const first = trip.destinations[0]
  const guide = useGuide(first?.cityId ?? null)
  if (first === undefined) return null
  const text =
    guide.data === null
      ? null
      : guide.data.text.length > 560
        ? `${guide.data.text.slice(0, 540).trimEnd()}…`
        : guide.data.text
  return (
    <Reveal className="h-full">
      <article className="mj-glass mj-card mj-zoom-parent flex h-full flex-col overflow-hidden rounded-[1.75rem]">
        <div className="relative overflow-hidden">
          <CoverPhoto
            destination={{ id: first.cityId, name: first.name }}
            className="aspect-[16/9] w-full"
            imageClassName="mj-zoom"
          >
            <div className="absolute inset-0 bg-gradient-to-t from-[#0d1528] via-transparent to-transparent" />
          </CoverPhoto>
        </div>
        <div className="flex flex-1 flex-col gap-3 p-6 sm:p-8">
          <MjEyebrow>Your first stop</MjEyebrow>
          <h3 className="flex items-center gap-3 text-[1.9rem] leading-tight font-extrabold tracking-tight">
            {first.name}
            <CountryFlag code={first.countryCode} />
          </h3>
          <p className="text-sm font-semibold text-[#9AAAC0]">
            {first.country} · {first.continent}
          </p>
          {text === null ? (
            guide.isLoading ? (
              <div aria-hidden="true" className="mt-2 flex flex-col gap-2">
                <span className="h-3 w-full rounded bg-white/6 motion-safe:animate-pulse" />
                <span className="h-3 w-5/6 rounded bg-white/6 motion-safe:animate-pulse" />
                <span className="h-3 w-2/3 rounded bg-white/6 motion-safe:animate-pulse" />
              </div>
            ) : null
          ) : (
            <p className="mt-1 leading-7 text-[#C9D3E1]">{text}</p>
          )}
          {guide.data?.sourceUrl != null && (
            <a
              href={guide.data.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-auto inline-flex items-center gap-1.5 self-start pt-2 text-sm font-bold text-[#FF9A52] hover:text-[#FFB27A]"
            >
              Read more on Wikipedia
              <ExternalIcon className="size-3.5" />
            </a>
          )}
        </div>
      </article>
    </Reveal>
  )
}

function StopsList({ trip, legs }: { trip: Trip; legs: TripLeg[] }) {
  return (
    <Reveal index={1} className="h-full">
      <section className="mj-glass flex h-full flex-col rounded-[1.75rem] p-6 sm:p-8">
        <MjEyebrow>Stops in order</MjEyebrow>
        <ol className="mt-6 flex flex-col">
          {trip.destinations.map((city, index) => {
            const leg = legs[index]
            return (
              <li key={city.id} className="flex gap-4">
                <div className="flex flex-col items-center">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-b from-[#FF8A3A] to-[#E2620F] text-xs font-extrabold text-white tabular-nums shadow-[0_8px_20px_-8px_rgb(244_119_33/0.8)]">
                    {pad(index + 1)}
                  </span>
                  {leg !== undefined && (
                    <span
                      aria-hidden="true"
                      className="w-px flex-1 bg-gradient-to-b from-[#F47721]/60 to-white/10"
                    />
                  )}
                </div>
                <div className={`flex min-w-0 flex-1 gap-3.5 ${leg !== undefined ? 'pb-6' : ''}`}>
                  <CoverPhoto
                    destination={{ id: city.cityId, name: city.name }}
                    small
                    credit={false}
                    className="size-14 shrink-0 rounded-xl ring-1 ring-white/10"
                  />
                  <div className="min-w-0 flex-1 pt-0.5">
                    <p className="truncate text-[1.05rem] font-extrabold">{city.name}</p>
                    <p className="truncate text-sm text-[#9AAAC0]">{city.country}</p>
                    {leg !== undefined && (
                      <p className="mt-1.5 flex items-center gap-1.5 text-xs font-bold text-[#FF9A52]">
                        <PlaneGlyph className="size-3.5" />
                        {formatDistance(leg.meters)} to {leg.to.name}
                      </p>
                    )}
                  </div>
                </div>
              </li>
            )
          })}
        </ol>
      </section>
    </Reveal>
  )
}

function Overview({ trip, onPlaces }: { trip: Trip; onPlaces: () => void }) {
  const report = tripReport(trip)
  const legs = tripLegs(trip)
  const first = trip.destinations[0]
  const last = trip.destinations.at(-1)
  return (
    <div className="flex flex-col gap-16">
      <dl className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <StatCard
          index={0}
          icon={<CalendarIcon className="size-5" />}
          value={report.days}
          label={plural(report.days, 'Day', 'Days')}
          detail={`${report.nights} ${plural(report.nights, 'night', 'nights')}`}
        />
        <StatCard
          index={1}
          icon={<PinSolidIcon className="size-5" />}
          value={report.cities}
          label={plural(report.cities, 'City', 'Cities')}
          detail={`${report.cities} of ${MAX_TRIP_CITIES} stops planned`}
        />
        <StatCard
          index={2}
          icon={<GlobeIcon className="size-5" />}
          value={report.countries.length}
          label={plural(report.countries.length, 'Country', 'Countries')}
          detail={report.continents.length > 0 ? report.continents.join(' · ') : 'No cities yet'}
        />
        <StatCard
          index={3}
          icon={<PlaneGlyph className="size-5" />}
          value={report.totalMeters}
          format={(value) => (report.totalMeters > 0 ? formatDistance(value) : '—')}
          label="Total distance"
          detail="Straight line between stops"
        />
      </dl>

      {first === undefined ? (
        <MjNotice
          title="Your route starts with a city"
          action={
            <button type="button" onClick={onPlaces} className={mjPrimary}>
              <PlusIcon className="size-4" strokeWidth="2.6" />
              Add your first stop
            </button>
          }
        >
          Add the cities you want to visit and TRIPLY draws your route.
        </MjNotice>
      ) : (
        <>
          <section>
            <MjHeading
              eyebrow="The route"
              title={
                last !== undefined && last.id !== first.id ? (
                  <>
                    From {first.name} <span className="text-[#9AAAC0]">to</span> {last.name}
                  </>
                ) : (
                  <>All about {first.name}</>
                )
              }
              aside={
                report.totalMeters > 0 ? (
                  <span className="mj-btn-glass rounded-full px-4 py-2 text-sm font-bold text-[#F4F7FC]">
                    {formatDistance(report.totalMeters)} · {legs.length}{' '}
                    {plural(legs.length, 'leg', 'legs')}
                  </span>
                ) : undefined
              }
            />
            <Reveal>
              <RouteMap trip={trip} />
            </Reveal>
          </section>

          <div className="grid gap-5 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
            <CityGuide trip={trip} />
            <StopsList trip={trip} legs={legs} />
          </div>
        </>
      )}
    </div>
  )
}

// ---- Itinerary -----------------------------------------------------------------------------

function Itinerary({ trip }: { trip: Trip }) {
  const dates = tripDates(trip)
  const now = today()
  const progress = tripProgress(trip).ratio

  return (
    <div className="flex flex-col gap-10">
      <MjHeading
        eyebrow="Itinerary"
        title={
          <>
            {dates.length} {plural(dates.length, 'day', 'days')} on the road
          </>
        }
        aside={
          <span className="text-sm font-semibold text-[#9AAAC0]">{formatTripDates(trip)}</span>
        }
      />

      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between text-xs font-bold text-[#9AAAC0]">
          <span>{tripCountdown(trip)}</span>
          <span className="tabular-nums">{Math.round(progress * 100)}% travelled</span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-white/8">
          <div
            className="mj-line-grow h-full rounded-full bg-gradient-to-r from-[#FFB27A] to-[#F47721]"
            style={delay(200, { width: `${progress * 100}%` })}
          />
        </div>
      </div>

      <MjSoon>
        Planning each day (which stop, what to do) is coming soon. For now your days are laid out on
        the calendar and your cities follow the order you added them.
      </MjSoon>

      <ol className="relative flex flex-col gap-4 lg:gap-0">
        <span
          aria-hidden="true"
          className="absolute top-2 bottom-2 left-[1.375rem] w-px bg-gradient-to-b from-[#F47721]/70 via-white/12 to-white/5 lg:left-1/2"
        />
        {dates.map((date, index) => {
          const iso = isoDay(date)
          const isToday = iso === now
          const isPast = iso < now
          const right = index % 2 === 1
          const tag =
            index === 0
              ? 'Journey begins'
              : index === dates.length - 1
                ? 'Last day'
                : date.getDay() === 0 || date.getDay() === 6
                  ? 'Weekend'
                  : null
          return (
            <Reveal
              as="li"
              key={iso}
              index={index % 4}
              className="relative grid grid-cols-[2.75rem_minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_4rem_minmax(0,1fr)] lg:gap-0 lg:py-3"
            >
              <span
                className={`relative z-10 flex size-11 items-center justify-center self-center rounded-full text-xs font-extrabold tabular-nums lg:col-start-2 lg:row-start-1 lg:mx-auto ${
                  isToday
                    ? 'mj-ping bg-[#F47721] text-white shadow-[0_0_30px_-4px_#F47721]'
                    : isPast
                      ? 'bg-[#17243A] text-[#9AAAC0] ring-1 ring-white/10'
                      : 'bg-[#080D19] text-[#F4F7FC] ring-2 ring-[#F47721]/50'
                }`}
              >
                <span className={isToday ? 'text-white' : ''}>{pad(index + 1)}</span>
              </span>
              <div
                className={`mj-glass mj-card mj-edge flex items-center gap-5 overflow-hidden rounded-[1.4rem] px-5 py-4 sm:px-6 lg:row-start-1 ${
                  right ? 'lg:col-start-3' : 'lg:col-start-1 lg:flex-row-reverse lg:text-right'
                } ${isToday ? 'ring-1 ring-[#F47721]/50' : ''} ${isPast ? 'opacity-70' : ''}`}
              >
                <div className="flex shrink-0 flex-col items-center">
                  <span className="text-[0.6rem] font-extrabold tracking-[0.22em] text-[#FF9A52] uppercase">
                    Day
                  </span>
                  <span className="text-[2.1rem] leading-none font-extrabold tracking-tight tabular-nums">
                    {pad(index + 1)}
                  </span>
                </div>
                <span
                  aria-hidden="true"
                  className="h-10 w-px shrink-0 bg-gradient-to-b from-transparent via-white/15 to-transparent"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-lg font-extrabold">{formatWeekday(date)}</p>
                  <p className="truncate text-sm text-[#9AAAC0]">{formatDayMonth(date)}</p>
                </div>
                {(isToday || tag !== null) && (
                  <span
                    className={`shrink-0 rounded-full px-3 py-1 text-[0.7rem] font-extrabold ${
                      isToday
                        ? 'bg-[#F47721] text-white'
                        : 'bg-white/6 text-[#C9D3E1] ring-1 ring-white/10'
                    }`}
                  >
                    {isToday ? 'Today' : tag}
                  </span>
                )}
              </div>
            </Reveal>
          )
        })}
      </ol>
    </div>
  )
}

// ---- Places --------------------------------------------------------------------------------

const PLACE_FILTERS: { id: PlaceCategory | 'all'; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'attraction', label: 'Attractions' },
  { id: 'museum', label: 'Museums' },
  { id: 'restaurant', label: 'Restaurants' },
  { id: 'cafe', label: 'Cafes' },
]

const PLACE_STYLE: Record<PlaceCategory, { label: string; icon: ReactNode; tone: string }> = {
  attraction: {
    label: 'Attraction',
    icon: <LandmarkIcon className="size-6" />,
    tone: 'from-[#F47721]/35 to-[#F47721]/5 text-[#FFB27A] ring-[#F47721]/25',
  },
  museum: {
    label: 'Museum',
    icon: <MuseumIcon className="size-6" />,
    tone: 'from-[#8C82F0]/35 to-[#8C82F0]/5 text-[#C9C3FF] ring-[#8C82F0]/25',
  },
  restaurant: {
    label: 'Restaurant',
    icon: <ForkKnifeIcon className="size-6" />,
    tone: 'from-[#E0627F]/35 to-[#E0627F]/5 text-[#FFBBCB] ring-[#E0627F]/25',
  },
  cafe: {
    label: 'Cafe',
    icon: <CoffeeIcon className="size-6" />,
    tone: 'from-[#C99A64]/35 to-[#C99A64]/5 text-[#F0D3AE] ring-[#C99A64]/25',
  },
}

const PLACES_PAGE = 12

/** Attractions, museums, restaurants and cafés near one of the trip's cities (OpenStreetMap). */
function CityPlaces({ cityId, cityName }: { cityId: string; cityName: string }) {
  const places = usePlaces(cityId)
  const [category, setCategory] = useState<PlaceCategory | 'all'>('all')
  const [limit, setLimit] = useState(PLACES_PAGE)
  const list = places.data?.places ?? []
  const counts = new Map<string, number>([['all', list.length]])
  for (const place of list) counts.set(place.category, (counts.get(place.category) ?? 0) + 1)
  const filtered = category === 'all' ? list : list.filter((place) => place.category === category)
  const shown = filtered.slice(0, limit)

  return (
    <div className="flex flex-col gap-6">
      <div
        role="group"
        aria-label="Place type"
        className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 py-1"
      >
        {PLACE_FILTERS.map((item) => {
          const active = category === item.id
          return (
            <button
              key={item.id}
              type="button"
              aria-pressed={active}
              onClick={() => {
                setCategory(item.id)
                setLimit(PLACES_PAGE)
              }}
              className={`inline-flex h-10 shrink-0 items-center gap-2 rounded-full px-4 text-sm font-bold transition-[background-color,color,box-shadow] duration-300 ${
                active
                  ? 'bg-[#F4F7FC] text-[#080D19] shadow-[0_10px_30px_-12px_rgb(255_255_255/0.5)]'
                  : 'mj-btn-glass text-[#C9D3E1] hover:text-white'
              }`}
            >
              {item.id !== 'all' && (
                <span className="[&>svg]:size-4">{PLACE_STYLE[item.id].icon}</span>
              )}
              {item.label}
              {places.data !== null && (
                <span
                  className={`text-xs tabular-nums ${active ? 'text-[#080D19]/60' : 'text-[#9AAAC0]'}`}
                >
                  {counts.get(item.id) ?? 0}
                </span>
              )}
            </button>
          )
        })}
      </div>

      {places.error !== null ? (
        <p role="alert" className="text-sm text-rose-200">
          Places near {cityName} could not be loaded.{' '}
          <button type="button" onClick={places.retry} className="font-bold underline">
            Try again
          </button>
        </p>
      ) : places.data === null ? (
        <div aria-hidden="true" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2, 3, 4, 5].map((index) => (
            <div
              key={index}
              className="h-36 rounded-[1.4rem] bg-white/5 motion-safe:animate-pulse"
            />
          ))}
        </div>
      ) : shown.length === 0 ? (
        <p className="text-sm text-[#9AAAC0]">Nothing of this kind was found near {cityName}.</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((place, index) => {
            const style = PLACE_STYLE[place.category]
            return (
              <Reveal as="li" key={place.id} index={index % 6}>
                <article className="mj-glass mj-card mj-edge group flex h-full flex-col gap-4 overflow-hidden rounded-[1.4rem] p-5">
                  <div className="flex items-start gap-4">
                    <span
                      className={`mj-icon flex size-14 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br ring-1 ${style.tone}`}
                    >
                      {style.icon}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[0.65rem] font-extrabold tracking-[0.2em] text-[#9AAAC0] uppercase">
                        {style.label}
                      </p>
                      <h4 className="mt-1 line-clamp-2 text-[1.05rem] leading-snug font-extrabold">
                        {place.name}
                      </h4>
                    </div>
                  </div>
                  {place.description !== null && (
                    <p className="line-clamp-2 text-sm leading-6 text-[#C9D3E1]">
                      {place.description}
                    </p>
                  )}
                  <div className="mt-auto flex items-end justify-between gap-3 border-t border-white/8 pt-3.5">
                    <p className="min-w-0 text-xs leading-5 text-[#9AAAC0]">
                      <span className="block truncate">
                        {place.address ?? 'Address not listed'}
                      </span>
                      <span className="font-bold text-[#F4F7FC]/80">
                        {formatDistance(place.distance)}
                      </span>{' '}
                      from the centre
                    </p>
                    <a
                      href={`https://www.openstreetmap.org/?mlat=${place.latitude}&mlon=${place.longitude}#map=18/${place.latitude}/${place.longitude}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex size-9 shrink-0 items-center justify-center rounded-full bg-white/6 text-[#C9D3E1] ring-1 ring-white/10 transition-colors group-hover:bg-[#F47721] group-hover:text-white group-hover:ring-transparent"
                    >
                      <MapIcon className="size-4" />
                      <span className="sr-only">Open {place.name} on OpenStreetMap</span>
                    </a>
                  </div>
                </article>
              </Reveal>
            )
          })}
        </ul>
      )}

      {filtered.length > shown.length && (
        <button
          type="button"
          onClick={() => setLimit((value) => value + PLACES_PAGE)}
          className={`${mjGlassButton} self-center`}
        >
          Show more ({filtered.length - shown.length})
        </button>
      )}

      {places.data !== null && places.data.attribution.length > 0 && (
        <p className="text-[0.7rem] text-[#9AAAC0]">
          {places.data.attribution.map((item, index) => (
            <span key={item.url}>
              {index > 0 && ' · '}
              <a href={item.url} target="_blank" rel="noopener noreferrer" className="underline">
                {item.text}
              </a>
            </span>
          ))}
        </p>
      )}
    </div>
  )
}

function Places({ trip }: { trip: Trip }) {
  const trips = useTrips()
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [cityId, setCityId] = useState<string | null>(null)
  const selected =
    trip.destinations.find((city) => city.cityId === cityId) ?? trip.destinations[0] ?? null
  const existing = new Set(trip.destinations.map((item) => item.cityId))

  async function run(key: string, action: () => Promise<unknown>) {
    if (busy !== null) return
    setBusy(key)
    setError(null)
    try {
      await action()
    } catch (caught) {
      setError(describeTripError(toApiError(caught)))
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="flex flex-col gap-16">
      <section>
        <MjHeading
          eyebrow="Places"
          title="Your stops"
          aside={
            <span className="text-sm font-semibold text-[#9AAAC0] tabular-nums">
              {trip.destinations.length} of {MAX_TRIP_CITIES} cities
            </span>
          }
        />
        <ol className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 lg:grid-cols-4">
          {trip.destinations.map((city, index) => (
            <Reveal as="li" key={city.id} index={index}>
              <div className="mj-card mj-zoom-parent group relative overflow-hidden rounded-[1.4rem] ring-1 ring-white/10">
                <CoverPhoto
                  destination={{ id: city.cityId, name: city.name }}
                  className="aspect-[3/4] w-full"
                  imageClassName="mj-zoom"
                >
                  <div className="absolute inset-0 bg-gradient-to-t from-[#080D19] via-[#080D19]/25 to-[#080D19]/30" />
                  <span className="absolute top-3 left-3 rounded-full bg-[#080D19]/60 px-2.5 py-1 text-xs font-extrabold text-[#FF9A52] tabular-nums ring-1 ring-white/10 backdrop-blur">
                    {pad(index + 1)}
                  </span>
                  <div className="absolute inset-x-0 bottom-0 p-4 pb-8">
                    <p className="truncate text-lg leading-tight font-extrabold">{city.name}</p>
                    <p className="flex items-center gap-1.5 truncate text-xs font-semibold text-[#C9D3E1]">
                      <CountryFlag code={city.countryCode} />
                      {city.country}
                    </p>
                  </div>
                </CoverPhoto>
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => void run(city.id, () => trips.removeCity(trip.id, city.id))}
                  className="absolute top-3 right-3 z-20 flex size-9 items-center justify-center rounded-full bg-[#080D19]/60 text-[#F4F7FC] ring-1 ring-white/15 backdrop-blur transition-colors hover:bg-rose-500 disabled:opacity-50"
                >
                  <CloseIcon className="size-4" />
                  <span className="sr-only">Remove {city.name}</span>
                </button>
              </div>
            </Reveal>
          ))}
          {trip.destinations.length < MAX_TRIP_CITIES && (
            <Reveal
              as="li"
              index={trip.destinations.length}
              className={trip.destinations.length === 0 ? 'col-span-2 md:col-span-3' : 'col-span-2'}
            >
              {/* The existing city search, on a light card so its form stays as designed. */}
              <div className="flex h-full flex-col justify-center gap-3 rounded-[1.4rem] border border-dashed border-white/18 bg-white/[0.03] p-4 sm:p-5">
                <p className="flex items-center gap-2 text-sm font-bold text-[#F4F7FC]">
                  <span className="flex size-7 items-center justify-center rounded-full bg-[#F47721] text-white">
                    <PlusIcon className="size-4" strokeWidth="2.6" />
                  </span>
                  Add a stop
                </p>
                <div className="rounded-2xl bg-[#F4F7FC] p-3.5 text-navy shadow-[0_20px_40px_-24px_rgb(0_0_0/0.9)]">
                  <CitySearch
                    exclude={existing}
                    disabled={busy !== null}
                    onPick={(city) =>
                      void run(`add-${city.id}`, () => trips.addCity(trip.id, city.id))
                    }
                  />
                </div>
              </div>
            </Reveal>
          )}
        </ol>
        {error !== null && (
          <p
            role="alert"
            className="mt-4 rounded-2xl bg-rose-500/10 px-4 py-3 text-sm text-rose-100 ring-1 ring-rose-400/25"
          >
            {error}
          </p>
        )}
      </section>

      <section>
        <MjHeading eyebrow="Nearby" title="Things to see and taste" />
        {selected === null ? (
          <p className="text-[#9AAAC0]">
            Add a city to see attractions, museums, restaurants and cafés.
          </p>
        ) : (
          <div className="flex flex-col gap-6">
            <div className="relative overflow-hidden rounded-[1.75rem] ring-1 ring-white/10">
              <CoverPhoto
                destination={{ id: selected.cityId, name: selected.name }}
                className="aspect-[16/9] w-full sm:aspect-[21/7]"
                imageClassName="mj-kenburns"
              >
                <div className="absolute inset-0 bg-gradient-to-r from-[#080D19]/90 via-[#080D19]/45 to-transparent" />
                <div className="absolute inset-y-0 left-0 flex flex-col justify-center gap-2 p-6 sm:p-10">
                  <MjEyebrow>Exploring</MjEyebrow>
                  <p className="text-[2rem] leading-none font-extrabold tracking-[-0.03em] sm:text-[3rem]">
                    {selected.name}
                  </p>
                  <p className="text-sm font-semibold text-[#C9D3E1]">{selected.country}</p>
                </div>
              </CoverPhoto>
            </div>
            {trip.destinations.length > 1 && (
              <div
                role="group"
                aria-label="City"
                className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 py-1"
              >
                {trip.destinations.map((city) => {
                  const active = selected.id === city.id
                  return (
                    <button
                      key={city.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setCityId(city.cityId)}
                      className={`inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full px-4 text-sm font-bold transition-colors ${
                        active
                          ? 'bg-[#F47721] text-white shadow-[0_10px_30px_-12px_#F47721]'
                          : 'mj-btn-glass text-[#C9D3E1] hover:text-white'
                      }`}
                    >
                      <PinSolidIcon className="size-3.5" />
                      {city.name}
                    </button>
                  )
                })}
              </div>
            )}
            <CityPlaces key={selected.cityId} cityId={selected.cityId} cityName={selected.name} />
          </div>
        )}
      </section>
    </div>
  )
}

// ---- Flights -------------------------------------------------------------------------------

/** Rough flying time for a straight-line distance: cruise ~800 km/h plus 30 min. */
function estimatedFlight(meters: number): string {
  const minutes = Math.round(((meters / 1000 / 800) * 60 + 30) / 5) * 5
  const hours = Math.floor(minutes / 60)
  return hours === 0 ? `${minutes} min` : `${hours}h ${pad(minutes % 60)}m`
}

function FlightCard({ leg, index }: { leg: TripLeg; index: number }) {
  const short = leg.meters < 300_000
  return (
    <Reveal as="li" index={index}>
      <article className="mj-glass mj-card mj-edge group overflow-hidden rounded-[1.75rem]">
        <div className="flex flex-col lg:flex-row">
          <div className="flex flex-1 flex-col gap-6 p-6 sm:p-8">
            <div className="flex items-center justify-between gap-3">
              <span className="text-[0.68rem] font-extrabold tracking-[0.24em] text-[#FF9A52] uppercase">
                Leg {pad(index + 1)}
              </span>
              <span className="rounded-full bg-white/6 px-3 py-1 text-[0.7rem] font-bold text-[#9AAAC0] ring-1 ring-white/10">
                Airline · not booked yet
              </span>
            </div>
            <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 sm:gap-6">
              <div className="min-w-0">
                <p className="text-[0.65rem] font-extrabold tracking-[0.2em] text-[#9AAAC0] uppercase">
                  From
                </p>
                <p className="mt-1 truncate text-[1.2rem] leading-tight font-extrabold tracking-tight sm:text-[2.1rem]">
                  {leg.from.name}
                </p>
                <p className="mt-1 flex items-center gap-1.5 truncate text-xs font-semibold text-[#9AAAC0]">
                  <CountryFlag code={leg.from.countryCode} />
                  {leg.from.country}
                </p>
              </div>
              <div className="flex w-16 flex-col items-center gap-2 sm:w-44">
                <span className="text-xs font-bold text-[#F4F7FC]/85 tabular-nums">
                  {estimatedFlight(leg.meters)}
                </span>
                <div className="relative flex w-full items-center">
                  <span className="size-1.5 shrink-0 rounded-full bg-[#9AAAC0]" />
                  <span className="h-px flex-1 border-t border-dashed border-white/25" />
                  <span className="size-1.5 shrink-0 rounded-full bg-[#F47721]" />
                  <PlaneGlyph className="absolute left-1/2 size-6 -translate-x-1/2 transition-transform duration-700 ease-out group-hover:translate-x-[60%] motion-reduce:transition-none" />
                </div>
                <span className="text-[0.7rem] font-semibold text-[#9AAAC0] tabular-nums">
                  {formatDistance(leg.meters)}
                </span>
              </div>
              <div className="min-w-0 text-right">
                <p className="text-[0.65rem] font-extrabold tracking-[0.2em] text-[#9AAAC0] uppercase">
                  To
                </p>
                <p className="mt-1 truncate text-[1.2rem] leading-tight font-extrabold tracking-tight sm:text-[2.1rem]">
                  {leg.to.name}
                </p>
                <p className="mt-1 flex items-center justify-end gap-1.5 truncate text-xs font-semibold text-[#9AAAC0]">
                  <CountryFlag code={leg.to.countryCode} />
                  {leg.to.country}
                </p>
              </div>
            </div>
            <p className="text-xs text-[#9AAAC0]">
              Est. flying time from the straight-line distance.
              {short && ' Under 300 km: rail or road may be quicker.'}
            </p>
          </div>

          {/* The ticket stub, with a perforated edge. */}
          <div className="relative flex flex-col justify-center gap-3 border-t border-dashed border-white/15 bg-white/[0.025] p-6 sm:p-8 lg:w-64 lg:border-t-0 lg:border-l">
            <span
              aria-hidden="true"
              className="absolute -top-3 -left-3 size-6 rounded-full bg-[#080D19] lg:-top-3 lg:-left-3"
            />
            <span
              aria-hidden="true"
              className="absolute -top-3 -right-3 size-6 rounded-full bg-[#080D19] lg:top-auto lg:-bottom-3 lg:-left-3"
            />
            <p className="text-sm font-semibold text-[#C9D3E1]">
              Compare flights for this leg on Google Flights.
            </p>
            <a
              href={flightSearchUrl(leg.from.name, leg.to.name)}
              target="_blank"
              rel="noopener noreferrer"
              className={mjPrimary}
            >
              Search flights
              <ExternalIcon className="size-3.5" />
            </a>
          </div>
        </div>
      </article>
    </Reveal>
  )
}

function Flights({ trip }: { trip: Trip }) {
  const legs = tripLegs(trip)
  return (
    <div className="flex flex-col gap-8">
      <MjHeading
        eyebrow="Flights"
        title={
          legs.length === 0 ? (
            'Your flights'
          ) : (
            <>
              {legs.length} {plural(legs.length, 'leg', 'legs')} to fly
            </>
          )
        }
      />
      <MjSoon>
        Saving flight bookings (airline, times, seats) to a trip is coming soon. Until then, look up
        each leg of your route on Google Flights.
      </MjSoon>
      {legs.length === 0 ? (
        <MjNotice title="Add at least two cities">
          Each step between two of your stops becomes a leg you can search flights for.
        </MjNotice>
      ) : (
        <ol className="flex flex-col gap-4">
          {legs.map((leg, index) => (
            <FlightCard key={`${leg.from.id}-${leg.to.id}`} leg={leg} index={index} />
          ))}
        </ol>
      )}
    </div>
  )
}

// ---- Collaborators -------------------------------------------------------------------------

function Collaborators({ trip }: { trip: Trip }) {
  const { user } = useAuth()
  const since = new Date(trip.createdAt).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })
  return (
    <div className="flex flex-col gap-8">
      <MjHeading
        eyebrow="Collaborators"
        title="Travellers"
        aside={<span className="text-sm font-semibold text-[#9AAAC0]">1 traveller</span>}
      />
      <ul className="grid gap-4 md:grid-cols-3">
        {user !== null && (
          <Reveal as="li" className="md:col-span-1">
            <article className="mj-glass mj-card mj-edge relative flex h-full flex-col items-center gap-4 overflow-hidden rounded-[1.75rem] px-6 py-9 text-center">
              <span
                aria-hidden="true"
                className="absolute -top-24 left-1/2 size-56 -translate-x-1/2 rounded-full bg-[#F47721]/15 blur-3xl"
              />
              <span className="relative rounded-full bg-gradient-to-br from-[#FFB27A] via-[#F47721] to-[#7a2f0a] p-[3px] shadow-[0_18px_40px_-16px_#F47721]">
                <span className="flex size-24 items-center justify-center overflow-hidden rounded-full bg-[#17243A] text-2xl font-extrabold">
                  {user.avatarUrl !== null ? (
                    <img src={user.avatarUrl} alt="" className="size-full object-cover" />
                  ) : (
                    initialsOf(user.displayName)
                  )}
                </span>
              </span>
              <div className="relative min-w-0">
                <p className="truncate text-xl font-extrabold">{user.displayName}</p>
                <p className="truncate text-sm text-[#9AAAC0]">{user.email}</p>
              </div>
              <span className="relative rounded-full bg-[#F47721]/15 px-3.5 py-1 text-xs font-extrabold tracking-wide text-[#FFB27A] ring-1 ring-[#F47721]/30">
                Owner · you
              </span>
              <p className="relative text-xs text-[#9AAAC0]">Planning since {since}</p>
            </article>
          </Reveal>
        )}
        {[0, 1].map((seat) => (
          <Reveal as="li" key={seat} index={seat + 1}>
            <div className="flex h-full min-h-56 flex-col items-center justify-center gap-3 rounded-[1.75rem] border border-dashed border-white/15 bg-white/[0.02] px-6 py-9 text-center">
              <span className="flex size-16 items-center justify-center rounded-full bg-white/5 text-[#9AAAC0] ring-1 ring-white/10">
                <UserIcon className="size-7" />
              </span>
              <p className="font-bold text-[#C9D3E1]">Open seat</p>
              <p className="max-w-[14rem] text-xs leading-5 text-[#9AAAC0]">
                A friend could plan this trip with you once invitations are available.
              </p>
            </div>
          </Reveal>
        ))}
      </ul>

      <Reveal>
        <section className="mj-glass flex flex-col gap-5 rounded-[1.75rem] p-6 sm:flex-row sm:items-center sm:p-8">
          <div className="flex-1">
            <h3 className="text-lg font-extrabold">Invite a traveller</h3>
            <p className="mt-1 text-sm leading-6 text-[#9AAAC0]">
              Inviting friends to plan together is not available yet: the TRIPLY service has no trip
              members or invitations. Share a summary of the trip instead.
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              disabled
              aria-describedby="invite-soon"
              className={`${mjGlassButton} cursor-not-allowed`}
            >
              <UserIcon className="size-4" />
              Invite
              <span
                id="invite-soon"
                className="rounded-full bg-[#F47721]/15 px-2 py-0.5 text-[0.6rem] font-extrabold tracking-[0.16em] text-[#FFB27A] uppercase"
              >
                Soon
              </span>
            </button>
            <ShareTripButton trip={trip} className={mjPrimary} />
          </div>
        </section>
      </Reveal>
    </div>
  )
}

// ---- Travel report -------------------------------------------------------------------------

function ReportNumber({ value, label, index }: { value: number; label: string; index: number }) {
  const [ref, inView] = useInView<HTMLDivElement>()
  const shown = useCountUp(value, inView, 1200 + index * 100)
  return (
    <div ref={ref} className="flex flex-col gap-2 border-t border-white/10 pt-4">
      <dt className="order-2 text-xs font-extrabold tracking-[0.18em] text-[#9AAAC0] uppercase">
        {label}
      </dt>
      <dd className="order-1 text-[3rem] leading-none font-extrabold tracking-[-0.05em] tabular-nums sm:text-[3.6rem]">
        {Math.round(shown)}
      </dd>
    </div>
  )
}

/** Share of the trip already behind the traveller, as a ring. */
function ProgressRing({ trip }: { trip: Trip }) {
  const [ref, inView] = useInView<HTMLDivElement>()
  const status = tripStatus(trip)
  const { elapsed, total, ratio } = tripProgress(trip)
  const circumference = 2 * Math.PI * 52
  return (
    <div ref={ref} className="flex items-center gap-6">
      <div className="relative size-36 shrink-0">
        <svg viewBox="0 0 120 120" className="size-full -rotate-90" aria-hidden="true">
          <circle
            cx="60"
            cy="60"
            r="52"
            fill="none"
            stroke="rgb(255 255 255 / 0.08)"
            strokeWidth="8"
          />
          <circle
            cx="60"
            cy="60"
            r="52"
            fill="none"
            stroke="#F47721"
            strokeWidth="8"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={inView ? circumference * (1 - ratio) : circumference}
            className="mj-ring"
          />
        </svg>
        <span className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-3xl font-extrabold tabular-nums">{Math.round(ratio * 100)}%</span>
          <span className="text-[0.65rem] font-bold tracking-[0.16em] text-[#9AAAC0] uppercase">
            travelled
          </span>
        </span>
      </div>
      <div className="min-w-0">
        <p className="text-lg font-extrabold">{STATUS_LABEL[status]}</p>
        <p className="text-sm text-[#9AAAC0]">{tripCountdown(trip)}</p>
        <p className="mt-2 text-sm text-[#C9D3E1] tabular-nums">
          {elapsed} of {total} {plural(total, 'day', 'days')}
        </p>
      </div>
    </div>
  )
}

function Report({ trip }: { trip: Trip }) {
  const report = tripReport(trip)
  const legs = tripLegs(trip)
  const longest = report.longestLeg?.meters ?? 0
  const first = trip.destinations[0]
  const last = trip.destinations.at(-1)
  const [barsRef, barsShown] = useInView<HTMLDivElement>()
  const citiesPerCountry = report.countries.map((country) => ({
    ...country,
    cities: trip.destinations.filter((city) => city.countryCode === country.code).length,
  }))
  const mostCities = Math.max(1, ...citiesPerCountry.map((country) => country.cities))

  return (
    <div className="flex flex-col gap-14">
      <Reveal>
        <header className="max-w-4xl">
          <MjEyebrow>Travel report</MjEyebrow>
          <p className="mt-5 text-[clamp(2rem,5.4vw,4rem)] leading-[1.02] font-extrabold tracking-[-0.04em]">
            {report.days} {plural(report.days, 'day', 'days')}.{' '}
            <span className="text-[#FF9A52]">
              {report.cities} {plural(report.cities, 'city', 'cities')}.
            </span>{' '}
            <span className="text-[#9AAAC0]">
              {report.countries.length} {plural(report.countries.length, 'country', 'countries')}.
            </span>
          </p>
          {first !== undefined && (
            <p className="mt-5 max-w-2xl text-lg leading-8 text-[#C9D3E1]">
              {last !== undefined && last.id !== first.id
                ? `From ${first.name} to ${last.name}`
                : `A stay in ${first.name}`}
              {report.totalMeters > 0 &&
                `, covering ${formatDistance(report.totalMeters)} in a straight line`}
              {report.continents.length > 0 && ` across ${report.continents.join(' and ')}`}.
            </p>
          )}
        </header>
      </Reveal>

      <dl className="grid grid-cols-2 gap-x-6 gap-y-8 sm:grid-cols-3 lg:grid-cols-6">
        <ReportNumber index={0} value={report.days} label="Days" />
        <ReportNumber index={1} value={report.nights} label="Nights" />
        <ReportNumber index={2} value={report.cities} label="Cities" />
        <ReportNumber index={3} value={report.countries.length} label="Countries" />
        <ReportNumber index={4} value={report.continents.length} label="Continents" />
        <div className="flex flex-col gap-2 border-t border-white/10 pt-4">
          <dt className="order-2 text-xs font-extrabold tracking-[0.18em] text-[#9AAAC0] uppercase">
            Days per city
          </dt>
          <dd className="order-1 text-[3rem] leading-none font-extrabold tracking-[-0.05em] tabular-nums sm:text-[3.6rem]">
            {report.daysPerCity === null ? '—' : report.daysPerCity.toFixed(1)}
          </dd>
        </div>
      </dl>

      <div className="grid gap-5 lg:grid-cols-2">
        <Reveal>
          <section className="mj-glass h-full rounded-[1.75rem] p-6 sm:p-8">
            <h3 className="text-lg font-extrabold">Journey progress</h3>
            <div className="mt-6">
              <ProgressRing trip={trip} />
            </div>
          </section>
        </Reveal>

        <Reveal index={1}>
          <section className="mj-glass h-full rounded-[1.75rem] p-6 sm:p-8">
            <h3 className="text-lg font-extrabold">Countries</h3>
            {citiesPerCountry.length === 0 ? (
              <p className="mt-2 text-sm text-[#9AAAC0]">
                Add cities to see the countries you visit.
              </p>
            ) : (
              <ul className="mt-6 flex flex-col gap-4" data-shown={barsShown ? '' : undefined}>
                {citiesPerCountry.map((country, index) => (
                  <li key={country.code} className="flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-3 text-sm">
                      <span className="flex min-w-0 items-center gap-2 font-bold">
                        <CountryFlag code={country.code} />
                        <span className="truncate">{country.name}</span>
                      </span>
                      <span className="shrink-0 text-[#9AAAC0] tabular-nums">
                        {country.cities} {plural(country.cities, 'city', 'cities')}
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-white/6">
                      <div
                        className="mj-bar h-full rounded-full bg-[#F47721]"
                        style={delay(index * 120, {
                          ['--mj-value' as string]: `${(country.cities / mostCities) * 100}%`,
                        })}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {report.continents.length > 0 && (
              <p className="mt-6 flex items-center gap-2 text-sm text-[#9AAAC0]">
                <GlobeIcon className="size-4 text-[#F47721]" />
                {report.continents.join(' · ')}
              </p>
            )}
          </section>
        </Reveal>
      </div>

      <Reveal>
        <section className="mj-glass rounded-[1.75rem] p-6 sm:p-8">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h3 className="text-lg font-extrabold">Distances</h3>
              <p className="mt-1 text-sm text-[#9AAAC0]">
                Straight-line distance of each leg, longest = full bar.
              </p>
            </div>
            <p className="text-sm text-[#9AAAC0]">
              Total{' '}
              <span className="text-xl font-extrabold text-[#F4F7FC]">
                {report.totalMeters > 0 ? formatDistance(report.totalMeters) : '—'}
              </span>
            </p>
          </div>
          {legs.length === 0 ? (
            <p className="mt-6 text-sm text-[#9AAAC0]">Add two or more cities to compare legs.</p>
          ) : (
            <div ref={barsRef} data-shown={barsShown ? '' : undefined} className="mt-7">
              <ol className="flex flex-col gap-5">
                {legs.map((leg, index) => {
                  const isLongest = leg.meters === longest
                  return (
                    <li
                      key={`${leg.from.id}-${leg.to.id}`}
                      title={`${leg.from.name} → ${leg.to.name}: ${formatDistance(leg.meters)}`}
                      className="grid gap-2 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_9rem] sm:items-center sm:gap-5"
                    >
                      <span className="flex min-w-0 items-center gap-2 text-sm font-bold">
                        <span className="text-[#9AAAC0] tabular-nums">{pad(index + 1)}</span>
                        <span className="truncate">
                          {leg.from.name} → {leg.to.name}
                        </span>
                      </span>
                      <div className="h-2.5 rounded-full bg-white/6">
                        <div
                          className={`mj-bar h-full rounded-full ${
                            isLongest ? 'bg-[#F47721]' : 'bg-[#F47721]/55'
                          }`}
                          style={delay(index * 140, {
                            ['--mj-value' as string]: `${longest > 0 ? (leg.meters / longest) * 100 : 0}%`,
                          })}
                        />
                      </div>
                      <span className="text-sm font-bold whitespace-nowrap text-[#C9D3E1] tabular-nums sm:text-right">
                        {formatDistance(leg.meters)}
                        {isLongest && legs.length > 1 && (
                          <span className="ml-1.5 text-[0.65rem] font-extrabold tracking-wider text-[#FF9A52] uppercase">
                            Longest
                          </span>
                        )}
                      </span>
                    </li>
                  )
                })}
              </ol>
            </div>
          )}
        </section>
      </Reveal>
    </div>
  )
}

// ---- Page ----------------------------------------------------------------------------------

/** A trip's own page: the cinematic hero, then its sections as tabs. */
export function TripDetailsPage({ tripId, onBack }: { tripId: string; onBack: () => void }) {
  const { status, openDialog } = useAuth()
  const trips = useTrips()
  const trip = trips.items?.find((item) => item.id === tripId) ?? null
  const [view, setView] = useState<{ section: SectionId; dir: 'next' | 'back' }>({
    section: 'overview',
    dir: 'next',
  })
  const [attempt, setAttempt] = useState(0)
  const [failure, setFailure] = useState<{ attempt: number; message: string } | null>(null)
  const loadError = failure?.attempt === attempt ? failure.message : null
  const tabsId = useId()
  const tabsAnchorRef = useRef<HTMLDivElement>(null)

  // Read the trip from the server: it checks the trip still exists and belongs to the user.
  const refresh = useEffectEvent((signal: AbortSignal) => trips.refresh(tripId, signal))
  useEffect(() => {
    if (status !== 'signed-in') return
    const controller = new AbortController()
    refresh(controller.signal).catch((caught: unknown) => {
      if (!controller.signal.aborted)
        setFailure({ attempt, message: describeTripError(toApiError(caught)) })
    })
    return () => controller.abort()
  }, [tripId, attempt, status])

  // Deleted from the edit dialog: the trip leaves the list, so go back to all trips.
  const seenRef = useRef(false)
  const leave = useEffectEvent(onBack)
  useEffect(() => {
    if (trip !== null) seenRef.current = true
    else if (seenRef.current) leave()
  }, [trip])

  function changeSection(next: SectionId) {
    if (next === view.section) return
    const from = SECTIONS.findIndex((item) => item.id === view.section)
    const to = SECTIONS.findIndex((item) => item.id === next)
    setView({ section: next, dir: to > from ? 'next' : 'back' })
    // Keep the tab bar in place: if the page has scrolled past it, bring the panel's top back.
    const anchor = tabsAnchorRef.current
    const scroller = anchor?.closest('[role="region"]')
    if (anchor != null && scroller != null) {
      const offset = anchor.getBoundingClientRect().top - scroller.getBoundingClientRect().top
      if (offset < 0) scroller.scrollBy({ top: offset - 8, behavior: 'smooth' })
    }
  }

  if (trip === null) {
    return (
      <MidnightShell label="Trip">
        <MidnightContainer className="pt-28 pb-24">
          <button type="button" onClick={onBack} className={`${mjSmallGlassButton} mb-8`}>
            <ArrowLeftIcon className="size-4" strokeWidth="2.4" />
            All trips
          </button>
          {status === 'signed-out' ? (
            <MjNotice
              title="Sign in to open this trip"
              action={
                <button
                  type="button"
                  onClick={() => openDialog('sign-in', 'Sign in to open this trip.')}
                  className={mjPrimary}
                >
                  Sign in
                </button>
              }
            >
              Trips are private: only their owner can open them.
            </MjNotice>
          ) : loadError !== null ? (
            <MjNotice
              tone="error"
              title="This trip could not be opened"
              action={
                <>
                  <button
                    type="button"
                    onClick={() => setAttempt((n) => n + 1)}
                    className={mjGlassButton}
                  >
                    Try again
                  </button>
                  <button type="button" onClick={onBack} className={mjPrimary}>
                    Back to My Trips
                  </button>
                </>
              }
            >
              {loadError}
            </MjNotice>
          ) : (
            <div aria-hidden="true" className="flex flex-col gap-6">
              <div className="aspect-[4/5] rounded-[1.75rem] bg-white/5 motion-safe:animate-pulse sm:aspect-[21/9]" />
              <div className="h-10 w-1/2 rounded-full bg-white/5" />
              <div className="h-4 w-1/3 rounded-full bg-white/5" />
            </div>
          )}
        </MidnightContainer>
      </MidnightShell>
    )
  }

  return (
    <MidnightShell label={trip.name}>
      <Hero trip={trip} onBack={onBack} />
      <MidnightContainer className="pt-3 pb-28">
        <div ref={tabsAnchorRef} />
        <TripTabs tabsId={tabsId} section={view.section} onChange={changeSection} />
        <div
          key={view.section}
          id={`${tabsId}-panel`}
          role="tabpanel"
          aria-labelledby={`${tabsId}-${view.section}`}
          data-dir={view.dir}
          className="mj-panel"
        >
          {view.section === 'overview' && (
            <Overview trip={trip} onPlaces={() => changeSection('places')} />
          )}
          {view.section === 'itinerary' && <Itinerary trip={trip} />}
          {view.section === 'places' && <Places trip={trip} />}
          {view.section === 'flights' && <Flights trip={trip} />}
          {view.section === 'collaborators' && <Collaborators trip={trip} />}
          {view.section === 'report' && <Report trip={trip} />}
        </div>
      </MidnightContainer>
    </MidnightShell>
  )
}
