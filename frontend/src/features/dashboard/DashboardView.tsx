import { type ReactNode, useEffect, useId, useState } from 'react'
import type { DashboardSection } from '../../app/experience.ts'
import {
  ArrowRightIcon,
  BookmarkIcon,
  CalendarIcon,
  CheckIcon,
  ChevronDownIcon,
  PinSolidIcon,
  PlusIcon,
  SparklesIcon,
  SuitcaseIcon,
} from '../../components/icons.tsx'
import { describeApiError } from '../../lib/api/errorMessages.ts'
import { useAuth } from '../auth/authContext.ts'
import { ALL_COUNTRIES } from '../destinations/filtering.ts'
import { useDestinations } from '../destinations/hooks/useDestinations.ts'
import { useDestinationPhotos } from '../destinations/media.ts'
import type { Destination } from '../destinations/types.ts'
import { useFavorites } from '../favorites/favoritesContext.ts'
import { TRIPS_API_AVAILABLE } from '../trips/api.ts'
import { DestinationPhoto, PhotoCredit } from './DestinationPhoto.tsx'

interface DashboardViewProps {
  section: DashboardSection
  onOpenDestination: (destination: Destination) => void
  onPlanTrip: () => void
  onExplore: () => void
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

function TripsCard({ onPlanTrip }: { onPlanTrip: () => void }) {
  const { status } = useAuth()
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
            ? 'Plan your first trip: choose a destination and add your dates.'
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
}: DashboardViewProps) {
  // Opening "Saved" or "My trips" from the menu moves focus (and the view) to that card.
  useEffect(() => {
    const heading = document.getElementById(`dashboard-${section}-title`)
    heading?.focus({ preventScroll: true })
    heading?.closest('section')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [section])

  return (
    <div className="no-scrollbar pointer-events-none absolute inset-x-0 top-[calc(var(--globe-y,40vh)+var(--globe-r,20vh)+1rem)] bottom-0 z-20 flex flex-col gap-4 overflow-y-auto px-4 pb-8 lg:inset-0 lg:block lg:overflow-visible lg:p-0">
      <h1 className="sr-only">Your travel dashboard</h1>
      <div className="enter-left flex flex-col gap-4 lg:absolute lg:top-[17vh] lg:left-[2vw] lg:w-[min(27vw,25rem)]">
        <TripsCard onPlanTrip={onPlanTrip} />
        <SavedCard onOpenDestination={onOpenDestination} onExplore={onExplore} />
      </div>
      <div className="enter-right lg:absolute lg:top-[27vh] lg:right-[1.5vw] lg:w-[min(27vw,22rem)]">
        <RecommendedCard onOpenDestination={onOpenDestination} />
      </div>
    </div>
  )
}
