import { type ReactNode, useEffect, useId, useState } from 'react'
import type { DashboardSection } from '../../app/experience.ts'
import {
  ArrowRightIcon,
  BookmarkIcon,
  CalendarIcon,
  CheckIcon,
  ChevronDownIcon,
  CloseIcon,
  PassportIcon,
  PinSolidIcon,
  PlusIcon,
  RouteIcon,
  SparklesIcon,
  StampIcon,
  SuitcaseIcon,
} from '../../components/icons.tsx'
import { describeApiError } from '../../lib/api/errorMessages.ts'
import { useAuth } from '../auth/authContext.ts'
import { ALL_COUNTRIES } from '../destinations/filtering.ts'
import { useDestinations } from '../destinations/hooks/useDestinations.ts'
import { useDestinationPhotos } from '../destinations/media.ts'
import type { CountryOption, Destination } from '../destinations/types.ts'
import { useFavorites } from '../favorites/favoritesContext.ts'
import { Stamp } from '../passport/Stamp.tsx'
import { usePassport } from '../passport/passportContext.ts'
import { TRIPS_API_AVAILABLE } from '../trips/api.ts'
import { InvitationsCard } from '../trips/InvitationsCard.tsx'
import { TripPlanner } from '../trips/TripPlanner.tsx'
import { useTrips } from '../trips/tripsContext.ts'
import { type TripSummary, tripStatus } from '../trips/types.ts'
import { DestinationPhoto, PhotoCredit } from './DestinationPhoto.tsx'

interface DashboardViewProps {
  section: DashboardSection
  onOpenDestination: (destination: Destination) => void
  onPlanTrip: () => void
  onExplore: () => void
  /** The trip whose route glows brightest on the globe. */
  selectedTripId: string | null
  onSelectTrip: (tripId: string) => void
  /** Countries for the passport's "add a stamp" list. */
  countries: CountryOption[]
}

const FEATURED_SEARCH = { query: '', countryCode: ALL_COUNTRIES, page: 1 }
const SAVED_TILES = 2

/** A collapsible glass card with an orange icon, a title and a chevron (reference 3). */
function DashboardCard({
  id,
  icon,
  title,
  className = '',
  children,
}: {
  id: string
  icon: ReactNode
  title: string
  className?: string
  children: ReactNode
}) {
  const [open, setOpen] = useState(true)
  const bodyId = useId()
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      data-earth-obstacle=""
      className={`glass pointer-events-auto rounded-[1.6rem] p-4 shadow-card ring-1 ring-white/70 sm:p-5 ${className}`}
    >
      <div className="flex items-center gap-3">
        <span className="text-brand">{icon}</span>
        <h2 id={`${id}-title`} tabIndex={-1} className="flex-1 text-xl font-extrabold text-navy">
          {title}
        </h2>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => setOpen((value) => !value)}
          className="flex size-9 items-center justify-center rounded-full text-navy hover:bg-sky-light"
        >
          <ChevronDownIcon
            className={`size-5 transition-transform duration-300 ${open ? '' : '-rotate-90'}`}
            strokeWidth="2.4"
          />
          <span className="sr-only">
            {open ? 'Collapse' : 'Expand'} {title}
          </span>
        </button>
      </div>
      <div id={bodyId} hidden={!open} className="mt-3">
        {children}
      </div>
    </section>
  )
}

/** A photo tile: the city's photo with a pin and its name, like reference 3. */
function PlaceTile({
  destination,
  onOpen,
  className = '',
  small = false,
  children,
}: {
  destination: Destination
  onOpen: () => void
  className?: string
  small?: boolean
  children?: ReactNode
}) {
  return (
    <div className={`group relative ${className}`}>
      <DestinationPhoto destination={destination} small={small} className="size-full rounded-2xl">
        <div className="absolute inset-0 bg-gradient-to-t from-navy/70 via-navy/5 to-transparent" />
      </DestinationPhoto>
      <button
        type="button"
        onClick={onOpen}
        className="absolute inset-0 flex items-end gap-1.5 rounded-2xl p-3 text-left text-white transition-shadow group-hover:shadow-[inset_0_0_0_3px_rgb(255_255_255/0.7)]"
      >
        <PinSolidIcon className="mb-0.5 size-4 shrink-0" />
        <span className="truncate text-base font-bold drop-shadow">{destination.name}</span>
        <span className="sr-only">, {destination.country}: open on the map</span>
      </button>
      {children}
    </div>
  )
}

const STATUS_LABEL = {
  planning: 'Planning',
  upcoming: 'Upcoming',
  ongoing: 'On the road',
  completed: 'Completed',
} as const
const STATUS_STYLE = {
  planning: 'bg-sky-light text-navy',
  upcoming: 'bg-sky text-navy',
  ongoing: 'bg-brand text-white',
  completed: 'bg-ink/10 text-ink-muted',
} as const
const shortDate = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
})

function dateRange(trip: TripSummary): string {
  if (trip.startDate === null || trip.endDate === null) return 'Dates not set'
  const start = shortDate.format(new Date(`${trip.startDate}T00:00:00Z`))
  const end = shortDate.format(new Date(`${trip.endDate}T00:00:00Z`))
  const year = trip.endDate.slice(0, 4)
  return start === end ? `${start} ${year}` : `${start} – ${end} ${year}`
}

/** Three letters for the boarding-pass look ("Istanbul" → "IST"). */
function cityCode(name: string): string {
  return (
    name
      .normalize('NFD')
      .replace(/[^A-Za-z]/g, '')
      .slice(0, 3)
      .toUpperCase() || '···'
  )
}

/** A trip as a small boarding pass: route codes, title, dates and status; selects its route. */
function TripPass({
  trip,
  selected,
  onSelect,
  onOpen,
}: {
  trip: TripSummary
  selected: boolean
  onSelect: () => void
  onOpen: () => void
}) {
  const status = tripStatus(trip)
  const first = trip.cities[0]
  const last = trip.cities.length > 1 ? trip.cities[trip.cities.length - 1] : undefined
  return (
    <div className="flex flex-col gap-1.5">
      <button
        type="button"
        aria-pressed={selected}
        onClick={onSelect}
        className={`relative flex w-full items-stretch overflow-hidden rounded-2xl text-left ring-1 transition-[box-shadow,background-color] ${
          selected
            ? 'bg-white shadow-[0_10px_24px_-12px_rgb(244_97_0/0.6)] ring-brand/60'
            : 'bg-white/75 ring-ink/10 hover:bg-white'
        }`}
      >
        <span className="flex min-w-0 flex-1 flex-col gap-1 px-3.5 py-3">
          <span className="flex items-center gap-2 text-[0.7rem] font-black tracking-[0.18em] text-brand-text">
            {first !== undefined ? cityCode(first.name) : '···'}
            <RouteIcon className="size-4 text-brand" />
            {last !== undefined ? cityCode(last.name) : first !== undefined ? '···' : ''}
          </span>
          <span className="truncate text-base font-extrabold text-navy">{trip.title}</span>
          <span className="truncate text-xs text-ink-muted">
            {trip.cities.length === 0
              ? 'No destinations yet'
              : trip.cities.map((city) => city.name).join(' → ')}
          </span>
          {trip.role !== 'OWNER' && (
            <span className="truncate text-[0.7rem] font-bold text-sky-900">
              Shared by {trip.ownerName} · {trip.role === 'EDITOR' ? 'you can edit' : 'view only'}
            </span>
          )}
        </span>
        {/* The perforated tear-off of a boarding pass. */}
        <span aria-hidden="true" className="my-2 border-l-2 border-dashed border-ink/15" />
        <span className="flex w-[6.2rem] shrink-0 flex-col items-center justify-center gap-1.5 px-2 text-center">
          <span className="text-xs font-bold text-navy">{dateRange(trip)}</span>
          <span
            className={`rounded-full px-2 py-0.5 text-[0.65rem] font-bold ${STATUS_STYLE[status]}`}
          >
            {STATUS_LABEL[status]}
          </span>
        </span>
      </button>
      {selected && (
        <button
          type="button"
          onClick={onOpen}
          className="flex h-10 items-center justify-center gap-2 rounded-full bg-navy text-sm font-bold text-white hover:bg-navy-soft"
        >
          Open day-by-day plan
          <ArrowRightIcon className="size-4" strokeWidth="2.6" />
        </button>
      )}
    </div>
  )
}

function TripsCard({
  onPlanTrip,
  selectedTripId,
  onSelectTrip,
  onOpenTrip,
}: {
  onPlanTrip: () => void
  selectedTripId: string | null
  onSelectTrip: (tripId: string) => void
  onOpenTrip: (tripId: string) => void
}) {
  const { status } = useAuth()
  const trips = useTrips()
  const [showAll, setShowAll] = useState(false)
  const list = trips.items ?? []

  if (status === 'signed-in' && list.length > 0) {
    const shown = showAll ? list : list.slice(0, 3)
    return (
      <DashboardCard
        id="dashboard-trips"
        icon={<SuitcaseIcon className="size-6" />}
        title="My trips"
      >
        <div className="flex flex-col gap-2.5">
          <ul className="flex flex-col gap-2.5">
            {shown.map((trip) => (
              <li key={trip.id}>
                <TripPass
                  trip={trip}
                  selected={trip.id === selectedTripId}
                  onSelect={() => onSelectTrip(trip.id)}
                  onOpen={() => onOpenTrip(trip.id)}
                />
              </li>
            ))}
          </ul>
          <p className="text-xs text-ink-muted">
            Select a trip to light up its route on the globe, then open its day-by-day plan.
          </p>
          <div className="flex items-center justify-between gap-2">
            {list.length > 3 ? (
              <button
                type="button"
                aria-expanded={showAll}
                onClick={() => setShowAll((value) => !value)}
                className="rounded-full px-3 py-1.5 text-sm font-bold text-brand-text hover:bg-brand-soft"
              >
                {showAll ? 'Show less' : `Show all ${list.length}`}
              </button>
            ) : (
              <span />
            )}
            <button
              type="button"
              onClick={onPlanTrip}
              className="flex h-10 items-center gap-2 rounded-full bg-accent px-4 text-sm font-bold text-white hover:bg-accent-strong"
            >
              <PlusIcon className="size-4" strokeWidth="2.6" />
              New trip
            </button>
          </div>
        </div>
      </DashboardCard>
    )
  }

  return (
    <DashboardCard id="dashboard-trips" icon={<SuitcaseIcon className="size-6" />} title="My trips">
      <div className="flex flex-col items-center gap-2 rounded-2xl bg-gradient-to-br from-sky-light to-white px-4 py-4 text-center">
        <span className="relative flex size-14 items-center justify-center rounded-full bg-white text-brand shadow-[0_8px_20px_-8px_rgb(7_29_64/0.35)]">
          <SuitcaseIcon className="size-7" />
          <span className="absolute -right-1 -bottom-1 flex size-7 items-center justify-center rounded-full bg-sky text-navy">
            <CalendarIcon className="size-4" strokeWidth="2.2" />
          </span>
        </span>
        <h3 className="text-lg font-bold text-navy">No trips planned yet</h3>
        <p className="max-w-[19rem] text-sm leading-[1.4rem] text-ink-muted">
          {TRIPS_API_AVAILABLE
            ? 'Plan your first trip: open a destination, press “Plan a trip” and add your dates.'
            : status === 'signed-in'
              ? 'Trip planning is coming soon. Start by finding where you want to go next.'
              : 'Trip planning is coming soon. Start by exploring where you want to go next.'}
        </p>
        <button
          type="button"
          onClick={onPlanTrip}
          className="mt-1 flex h-11 items-center gap-2 rounded-full bg-accent px-5 text-sm font-bold text-white shadow-cta hover:bg-accent-strong"
        >
          Plan a trip
          <ArrowRightIcon className="size-4" strokeWidth="2.6" />
        </button>
      </div>
    </DashboardCard>
  )
}

/** The credit of one Saved tile's photo (Unsplash or Wikimedia Commons). */
function TileCredit({ destination }: { destination: Destination }) {
  const photo = useDestinationPhotos(destination.id, destination.name).data?.[0] ?? null
  if (photo === null) return null
  return <PhotoCredit photo={photo} className="truncate" />
}

function SavedCard({
  onOpenDestination,
  onExplore,
}: {
  onOpenDestination: (destination: Destination) => void
  onExplore: () => void
}) {
  const { status, openDialog } = useAuth()
  const favorites = useFavorites()
  const [showAll, setShowAll] = useState(false)
  const items = favorites.items ?? []

  let body: ReactNode
  if (
    status === 'checking' ||
    (status === 'signed-in' && favorites.isLoading && favorites.items === null)
  ) {
    body = (
      <div aria-hidden="true" className="grid grid-cols-2 gap-3">
        <div className="aspect-[4/3] rounded-2xl bg-sky-light motion-safe:animate-pulse" />
        <div className="aspect-[4/3] rounded-2xl bg-sky-light motion-safe:animate-pulse" />
      </div>
    )
  } else if (status === 'signed-out') {
    body = (
      <div className="flex flex-col items-start gap-3 rounded-2xl bg-sky-light/70 p-4">
        <p className="text-sm leading-6 text-ink-muted">
          Sign in to keep the places you love in one list and see them on your globe.
        </p>
        <button
          type="button"
          onClick={() => openDialog('sign-in', 'Sign in to see your saved destinations.')}
          className="h-10 rounded-full bg-accent px-5 text-sm font-bold text-white hover:bg-accent-strong"
        >
          Sign in
        </button>
      </div>
    )
  } else if (favorites.error !== null && favorites.items === null) {
    body = (
      <div role="alert" className="flex flex-col items-start gap-3 rounded-2xl bg-rose-50 p-4">
        <p className="text-sm text-rose-900">{describeApiError(favorites.error).description}</p>
        <button
          type="button"
          onClick={favorites.retry}
          className="h-10 rounded-full bg-accent px-5 text-sm font-bold text-white hover:bg-accent-strong"
        >
          Try again
        </button>
      </div>
    )
  } else if (items.length === 0) {
    body = (
      <div className="flex flex-col items-start gap-3 rounded-2xl bg-sky-light/70 p-4">
        <p className="text-sm leading-6 text-ink-muted">
          Nothing saved yet. Tap the heart on a destination to keep it here.
        </p>
        <button
          type="button"
          onClick={onExplore}
          className="flex h-10 items-center gap-2 rounded-full bg-white px-4 text-sm font-bold text-navy ring-1 ring-ink/10 hover:bg-sky-light"
        >
          Explore destinations
          <ArrowRightIcon className="size-4" />
        </button>
      </div>
    )
  } else {
    const tiles = items.slice(0, SAVED_TILES)
    const rest = items.slice(SAVED_TILES)
    body = (
      <div className="flex flex-col gap-3">
        <ul className="grid grid-cols-2 gap-3">
          {tiles.map((destination) => (
            <li key={destination.id}>
              <PlaceTile
                destination={destination}
                small
                onOpen={() => onOpenDestination(destination)}
                className="aspect-[4/3]"
              />
            </li>
          ))}
        </ul>
        {rest.length > 0 && (
          <>
            {showAll && (
              <ul className="flex flex-col">
                {rest.map((destination) => (
                  <li key={destination.id}>
                    <button
                      type="button"
                      onClick={() => onOpenDestination(destination)}
                      className="flex h-10 w-full items-center gap-2 rounded-xl px-2 text-left text-sm font-semibold text-navy hover:bg-sky-light"
                    >
                      <PinSolidIcon className="size-4 text-brand" />
                      {destination.name}
                      <span className="font-normal text-ink-muted">{destination.country}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <button
              type="button"
              aria-expanded={showAll}
              onClick={() => setShowAll((value) => !value)}
              className="self-start rounded-full px-3 py-1.5 text-sm font-bold text-brand-text hover:bg-brand-soft"
            >
              {showAll ? 'Show less' : `Show all ${items.length}`}
            </button>
          </>
        )}
        <div className="flex flex-col gap-0.5 text-ink-muted">
          {tiles.map((destination) => (
            <TileCredit key={destination.id} destination={destination} />
          ))}
        </div>
      </div>
    )
  }

  return (
    <DashboardCard id="dashboard-saved" icon={<BookmarkIcon className="size-6" />} title="Saved">
      {body}
    </DashboardCard>
  )
}

/** One featured destination a day (the same all day, a new one tomorrow), never random noise. */
function dailyIndex(count: number): number {
  const day = Math.floor(Date.now() / 86_400_000)
  return count === 0 ? 0 : day % count
}

function RecommendedCard({ onOpenDestination }: { onOpenDestination: (d: Destination) => void }) {
  const featured = useDestinations(FEATURED_SEARCH)
  const favorites = useFavorites()
  const [offset, setOffset] = useState(0)
  const [message, setMessage] = useState<string | null>(null)
  const list = (featured.data ?? featured.lastData)?.items ?? []
  const pick = list.length > 0 ? list[(dailyIndex(list.length) + offset) % list.length] : undefined
  const photo = useDestinationPhotos(pick?.id ?? null, pick?.name).data?.[0] ?? null

  async function save(destination: Destination) {
    setMessage(null)
    try {
      await favorites.toggle(destination)
    } catch {
      setMessage('That did not work. Please try again.')
    }
  }

  let body: ReactNode
  if (featured.error !== null && pick === undefined) {
    body = (
      <div role="alert" className="flex flex-col items-start gap-3 rounded-2xl bg-rose-50 p-4">
        <p className="text-sm text-rose-900">{describeApiError(featured.error).description}</p>
        <button
          type="button"
          onClick={featured.retry}
          className="h-10 rounded-full bg-accent px-5 text-sm font-bold text-white hover:bg-accent-strong"
        >
          Try again
        </button>
      </div>
    )
  } else if (pick === undefined) {
    body = (
      <div
        aria-hidden="true"
        className="aspect-[5/4] rounded-2xl bg-sky-light motion-safe:animate-pulse"
      />
    )
  } else {
    const saved = favorites.isSaved(pick.id)
    const busy = favorites.pending.has(pick.id)
    body = (
      <div className="flex flex-col gap-2">
        <PlaceTile
          destination={pick}
          onOpen={() => onOpenDestination(pick)}
          className="aspect-[5/4]"
        >
          <button
            type="button"
            onClick={() => void save(pick)}
            disabled={busy}
            aria-pressed={saved}
            className={`absolute right-3 bottom-3 flex size-11 items-center justify-center rounded-full shadow-[0_6px_14px_-4px_rgb(7_29_64/0.5)] transition-colors ${
              saved ? 'bg-brand-hover text-white' : 'bg-white text-brand hover:bg-brand-soft'
            }`}
          >
            {saved ? (
              <CheckIcon className="size-5" strokeWidth="2.8" />
            ) : (
              <PlusIcon className="size-6" strokeWidth="2.6" />
            )}
            <span className="sr-only">
              {saved ? `Remove ${pick.name} from saved` : `Save ${pick.name}`}
            </span>
          </button>
        </PlaceTile>
        {photo !== null && <PhotoCredit photo={photo} className="text-ink-muted" />}
        <div className="flex items-center justify-between gap-2">
          <p className="truncate text-sm text-ink-muted">
            {pick.country} · {pick.continent}
          </p>
          {list.length > 1 && (
            <button
              type="button"
              onClick={() => setOffset((value) => value + 1)}
              className="shrink-0 rounded-full px-3 py-1.5 text-sm font-bold text-brand-text hover:bg-brand-soft"
            >
              Another idea
            </button>
          )}
        </div>
        {message !== null && (
          <p role="alert" className="text-sm text-rose-900">
            {message}
          </p>
        )}
      </div>
    )
  }

  return (
    <DashboardCard
      id="dashboard-recommended"
      icon={<SparklesIcon className="size-6" />}
      title="Recommended"
    >
      {body}
    </DashboardCard>
  )
}

const todayLocal = () => {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

/** The digital passport: statistics, the stamps, and a small form to add one. */
function PassportCard({ countries }: { countries: CountryOption[] }) {
  const { status, openDialog } = useAuth()
  const passport = usePassport()
  const [code, setCode] = useState('')
  const [date, setDate] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const data = passport.passport
  const stamped = new Set((data?.stamps ?? []).map((stamp) => stamp.countryCode))
  const choices = countries.filter((option) => !stamped.has(option.code))
  const busy = code !== '' && passport.pending.has(code)

  async function addStamp() {
    const option = countries.find((item) => item.code === code)
    if (option === undefined) return
    setMessage(null)
    try {
      await passport.stamp(option.code, option.name, date === '' ? undefined : date)
      setCode('')
      setDate('')
    } catch {
      setMessage('The stamp did not work. Please try again.')
    }
  }

  async function removeStamp(countryCode: string) {
    setMessage(null)
    try {
      await passport.remove(countryCode)
    } catch {
      setMessage('That did not work. Please try again.')
    }
  }

  let body: ReactNode
  if (status === 'signed-out') {
    body = (
      <div className="flex flex-col items-start gap-3 rounded-2xl bg-sky-light/70 p-4">
        <p className="text-sm leading-6 text-ink-muted">
          Sign in to collect a stamp for every country you visit and paint them on your globe.
        </p>
        <button
          type="button"
          onClick={() => openDialog('sign-in', 'Sign in to open your travel passport.')}
          className="h-10 rounded-full bg-accent px-5 text-sm font-bold text-white hover:bg-accent-strong"
        >
          Sign in
        </button>
      </div>
    )
  } else if (passport.error !== null && data === null) {
    body = (
      <div role="alert" className="flex flex-col items-start gap-3 rounded-2xl bg-rose-50 p-4">
        <p className="text-sm text-rose-900">{describeApiError(passport.error).description}</p>
        <button
          type="button"
          onClick={passport.retry}
          className="h-10 rounded-full bg-accent px-5 text-sm font-bold text-white hover:bg-accent-strong"
        >
          Try again
        </button>
      </div>
    )
  } else if (data === null) {
    body = (
      <div aria-hidden="true" className="h-40 rounded-2xl bg-sky-light motion-safe:animate-pulse" />
    )
  } else {
    const { stats } = data
    body = (
      <div className="flex flex-col gap-3">
        <div className="rounded-2xl bg-gradient-to-br from-[#0b2a57] to-navy p-3.5 text-white">
          <p className="text-sm">
            <span className="text-2xl font-extrabold">{stats.countries}</span>{' '}
            {stats.countries === 1 ? 'country' : 'countries'} ·{' '}
            <span className="text-2xl font-extrabold">{stats.continents}</span>{' '}
            {stats.continents === 1 ? 'continent' : 'continents'}
          </p>
          <div
            role="meter"
            aria-label="Share of the world visited"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={stats.percentOfWorld}
            className="mt-2 h-2 overflow-hidden rounded-full bg-white/20"
          >
            <div
              className="h-full rounded-full bg-[#ffc53d]"
              style={{
                width: `${Math.min(100, Math.max(stats.countries > 0 ? 2 : 0, stats.percentOfWorld))}%`,
              }}
            />
          </div>
          <p className="mt-1.5 text-xs text-white/80">
            {stats.percentOfWorld}% of the world's {stats.totalCountries} countries and territories
            · painted gold on your globe
          </p>
        </div>

        {data.stamps.length === 0 ? (
          <p className="rounded-2xl bg-sky-light/70 p-3 text-sm leading-6 text-ink-muted">
            No stamps yet. Add the countries you have been to, or press “Stamp my passport” on a
            destination.
          </p>
        ) : (
          <ul className="grid grid-cols-3 gap-x-1 gap-y-3 rounded-2xl bg-[#fffaf0] p-3 ring-1 ring-[#e9dcc0]">
            {data.stamps.map((stamp) => (
              <li key={stamp.countryCode} className="group relative flex justify-center">
                <Stamp stamp={stamp} size="sm" />
                <span className="sr-only">
                  {stamp.country}
                  {stamp.firstVisitedOn !== null ? `, first visited ${stamp.firstVisitedOn}` : ''}
                </span>
                <button
                  type="button"
                  onClick={() => void removeStamp(stamp.countryCode)}
                  disabled={passport.pending.has(stamp.countryCode)}
                  className="absolute -top-1 right-0 flex size-6 items-center justify-center rounded-full bg-white text-ink-muted opacity-0 shadow ring-1 ring-ink/10 transition-opacity group-hover:opacity-100 hover:text-rose-700 focus:opacity-100"
                >
                  <CloseIcon className="size-3.5" />
                  <span className="sr-only">Remove the stamp of {stamp.country}</span>
                </button>
              </li>
            ))}
          </ul>
        )}

        <form
          onSubmit={(event) => {
            event.preventDefault()
            void addStamp()
          }}
          className="flex flex-col gap-2"
        >
          <div className="flex gap-2">
            <label className="sr-only" htmlFor="passport-country">
              Country
            </label>
            <select
              id="passport-country"
              value={code}
              onChange={(event) => setCode(event.target.value)}
              className="h-10 min-w-0 flex-1 rounded-xl bg-white px-2 text-sm text-navy ring-1 ring-ink/15"
            >
              <option value="">Add a country…</option>
              {choices.map((option) => (
                <option key={option.code} value={option.code}>
                  {option.name}
                </option>
              ))}
            </select>
            <label className="sr-only" htmlFor="passport-date">
              First visit (optional)
            </label>
            <input
              id="passport-date"
              type="date"
              value={date}
              max={todayLocal()}
              onChange={(event) => setDate(event.target.value)}
              className="h-10 w-[8.6rem] rounded-xl bg-white px-2 text-sm text-navy ring-1 ring-ink/15"
            />
          </div>
          <button
            type="submit"
            disabled={code === '' || busy}
            className="flex h-10 items-center justify-center gap-2 rounded-full bg-accent text-sm font-bold text-white hover:bg-accent-strong disabled:opacity-50"
          >
            <StampIcon className="size-4" strokeWidth="2.2" />
            Stamp it
          </button>
        </form>
        {message !== null && (
          <p role="alert" className="text-sm text-rose-900">
            {message}
          </p>
        )}
      </div>
    )
  }

  return (
    <DashboardCard
      id="dashboard-passport"
      icon={<PassportIcon className="size-6" />}
      title="Passport"
    >
      {body}
    </DashboardCard>
  )
}

/**
 * The personal dashboard (reference 3): the user's trips and saved places on the left, a
 * recommendation on the right, the globe with their pins in the middle. Every card shows
 * real data or an honest empty / sign-in / error state.
 */
export function DashboardView({
  section,
  onOpenDestination,
  onPlanTrip,
  onExplore,
  selectedTripId,
  onSelectTrip,
  countries,
}: DashboardViewProps) {
  // The trip whose planner (itinerary, people, sharing) is open, if any.
  const [openTripId, setOpenTripId] = useState<string | null>(null)
  function openTrip(tripId: string) {
    onSelectTrip(tripId)
    setOpenTripId(tripId)
  }

  // Opening "Saved" or "My trips" from the menu moves focus (and the view) to that card.
  useEffect(() => {
    const heading = document.getElementById(`dashboard-${section}-title`)
    heading?.focus({ preventScroll: true })
    heading?.closest('section')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [section])

  return (
    <div className="no-scrollbar pointer-events-none absolute inset-x-0 top-[calc(var(--globe-y,40vh)+var(--globe-r,20vh)+1rem)] bottom-0 z-20 flex flex-col gap-4 overflow-y-auto px-4 pb-8 lg:inset-0 lg:block lg:overflow-visible lg:p-0">
      <h1 className="sr-only">Your travel dashboard</h1>
      <div className="enter-left no-scrollbar flex flex-col gap-4 lg:absolute lg:top-[17vh] lg:bottom-6 lg:left-[2vw] lg:w-[min(27vw,25rem)] lg:overflow-y-auto">
        <InvitationsCard onOpenTrip={openTrip} />
        <TripsCard
          onPlanTrip={onPlanTrip}
          selectedTripId={selectedTripId}
          onSelectTrip={onSelectTrip}
          onOpenTrip={openTrip}
        />
        <SavedCard onOpenDestination={onOpenDestination} onExplore={onExplore} />
      </div>
      <div className="enter-right no-scrollbar flex flex-col gap-4 lg:absolute lg:top-[17vh] lg:right-[1.5vw] lg:bottom-6 lg:w-[min(27vw,22rem)] lg:overflow-y-auto">
        <PassportCard countries={countries} />
        <RecommendedCard onOpenDestination={onOpenDestination} />
      </div>
      {openTripId !== null && (
        <TripPlanner tripId={openTripId} onClose={() => setOpenTripId(null)} />
      )}
    </div>
  )
}
