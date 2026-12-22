import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRightIcon,
  BookmarkIcon,
  CloseIcon,
  CoffeeIcon,
  ForkKnifeIcon,
  GlobeIcon,
  HeartIcon,
  LandmarkIcon,
  MuseumIcon,
  PinSolidIcon,
  PlusIcon,
} from '../../components/icons.tsx'
import { describeApiError } from '../../lib/api/errorMessages.ts'
import { useAuth } from '../auth/authContext.ts'
import {
  ComingSoon,
  CoverPhoto,
  EmptyState,
  Eyebrow,
  PageShell,
  primaryButton,
  secondaryButton,
} from '../dashboard/pageUi.tsx'
import { ALL_COUNTRIES } from '../destinations/filtering.ts'
import { useDestinations } from '../destinations/hooks/useDestinations.ts'
import type { Destination } from '../destinations/types.ts'
import { AddToTrip } from '../trips/AddToTrip.tsx'
import { useFavorites } from './favoritesContext.ts'

/**
 * The categories of the Saved collection. The favorites API (GET/PUT/DELETE /favorites)
 * stores cities only, so every saved item today is a City; the other categories are shown
 * so the collection has its final shape, each with an honest "coming soon" state.
 */
type Category =
  'all' | 'destinations' | 'cities' | 'attractions' | 'museums' | 'restaurants' | 'cafes'

const CATEGORIES: { id: Category; label: string; icon: ReactNode; supported: boolean }[] = [
  { id: 'all', label: 'All', icon: null, supported: true },
  {
    id: 'destinations',
    label: 'Destinations',
    icon: <GlobeIcon className="size-4" />,
    supported: false,
  },
  { id: 'cities', label: 'Cities', icon: <PinSolidIcon className="size-4" />, supported: true },
  {
    id: 'attractions',
    label: 'Attractions',
    icon: <LandmarkIcon className="size-4" />,
    supported: false,
  },
  { id: 'museums', label: 'Museums', icon: <MuseumIcon className="size-4" />, supported: false },
  {
    id: 'restaurants',
    label: 'Restaurants',
    icon: <ForkKnifeIcon className="size-4" />,
    supported: false,
  },
  { id: 'cafes', label: 'Cafes', icon: <CoffeeIcon className="size-4" />, supported: false },
]

const FEATURED_SEARCH = { query: '', countryCode: ALL_COUNTRIES, page: 1 }
const INSPIRATION_COUNT = 4

/** "Add to trip": the existing AddToTrip panel in a small popover under the card. */
function AddToTripPopover({
  destination,
  onClose,
}: {
  destination: Destination
  onClose: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && ref.current?.contains(event.target) !== true) onClose()
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    ref.current?.querySelector<HTMLElement>('button')?.focus()
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [onClose])
  return (
    <div
      ref={ref}
      role="dialog"
      aria-label={`Add ${destination.name} to a trip`}
      className="absolute inset-x-0 top-full z-20 mt-2 flex max-h-[22rem] flex-col gap-2 overflow-y-auto rounded-2xl bg-surface p-4 text-sm shadow-[0_24px_50px_-18px_rgb(7_29_64/0.45)] ring-1 ring-ink/8"
    >
      <div className="flex items-center justify-between">
        <p className="text-[0.7rem] font-extrabold tracking-[0.16em] text-brand-text uppercase">
          Add to My Trip
        </p>
        <button
          type="button"
          onClick={onClose}
          className="flex size-8 items-center justify-center rounded-full text-slate hover:bg-ink/5"
        >
          <CloseIcon className="size-4" />
          <span className="sr-only">Close</span>
        </button>
      </div>
      <AddToTrip destination={destination} />
    </div>
  )
}

/** One saved city: a tall photo with its name, the category, and the two actions. */
function SavedItemCard({
  destination,
  featured,
  onOpen,
}: {
  destination: Destination
  featured: boolean
  onOpen: () => void
}) {
  const favorites = useFavorites()
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const busy = favorites.pending.has(destination.id)

  async function remove() {
    setError(null)
    try {
      await favorites.toggle(destination)
    } catch {
      setError('It could not be removed. Please try again.')
    }
  }

  return (
    <article className="group relative flex w-full flex-col">
      <div
        className={`relative flex flex-col overflow-hidden rounded-[1.25rem] shadow-[0_24px_48px_-30px_rgb(7_29_64/0.6)] ${featured ? 'sm:flex-1' : ''}`}
      >
        <CoverPhoto
          destination={destination}
          small={!featured}
          className={`w-full ${featured ? 'aspect-[4/5] sm:aspect-auto sm:min-h-[30rem] sm:flex-1' : 'aspect-[4/5]'}`}
        >
          <div className="absolute inset-0 bg-gradient-to-t from-midnight/80 via-midnight/10 to-transparent" />
          <button
            type="button"
            onClick={onOpen}
            className="absolute inset-0 flex flex-col justify-end gap-1 p-5 pb-9 text-left text-white"
          >
            <span className="text-[0.7rem] font-extrabold tracking-[0.18em] text-white/80 uppercase">
              City
            </span>
            <span
              className={`font-extrabold tracking-tight drop-shadow ${featured ? 'text-[2.4rem] leading-none' : 'text-2xl leading-tight'}`}
            >
              {destination.name}
            </span>
            <span className="flex items-center gap-1.5 text-sm text-white/90">
              <PinSolidIcon className="size-3.5" />
              {destination.country} · {destination.continent}
            </span>
            <span className="sr-only">: open on the map</span>
          </button>
        </CoverPhoto>
        <button
          type="button"
          onClick={() => void remove()}
          disabled={busy}
          className="absolute top-3 right-3 z-10 flex size-10 items-center justify-center rounded-full bg-surface/92 text-brand shadow backdrop-blur transition-colors hover:bg-surface disabled:opacity-60"
        >
          <HeartIcon filled className="size-5" />
          <span className="sr-only">Remove {destination.name} from saved</span>
        </button>
      </div>
      <div className="relative flex items-center gap-2 px-1 pt-3">
        <button
          type="button"
          aria-expanded={adding}
          onClick={() => setAdding((value) => !value)}
          className="inline-flex h-10 items-center gap-1.5 rounded-full bg-midnight px-4 text-sm font-bold text-white transition-colors hover:bg-midnight-soft"
        >
          <PlusIcon className="size-4" strokeWidth="2.6" />
          Add to My Trip
          <span className="sr-only"> ({destination.name})</span>
        </button>
        <button
          type="button"
          onClick={() => void remove()}
          disabled={busy}
          className="inline-flex h-10 items-center rounded-full px-3 text-sm font-bold text-ink-muted hover:bg-ink/5 hover:text-navy disabled:opacity-60"
        >
          {busy ? 'Removing…' : 'Remove'}
          <span className="sr-only"> {destination.name}</span>
        </button>
        {adding && <AddToTripPopover destination={destination} onClose={() => setAdding(false)} />}
      </div>
      {error !== null && (
        <p role="alert" className="px-1 pt-1 text-sm text-rose-900">
          {error}
        </p>
      )}
    </article>
  )
}

/** Featured destinations the user has not saved yet, one tap to save. */
function Inspiration({ onOpen }: { onOpen: (destination: Destination) => void }) {
  const featured = useDestinations(FEATURED_SEARCH)
  const favorites = useFavorites()
  const list = ((featured.data ?? featured.lastData)?.items ?? [])
    .filter((item) => !favorites.isSaved(item.id))
    .slice(0, INSPIRATION_COUNT)
  if (list.length === 0) return null
  return (
    <section className="mt-20 border-t border-ink/8 pt-12">
      <Eyebrow>Inspiration</Eyebrow>
      <h2 className="mt-2 mb-7 text-[1.9rem] leading-tight font-extrabold tracking-tight text-navy">
        Places you might love
      </h2>
      <ul className="grid grid-cols-2 gap-x-5 gap-y-8 lg:grid-cols-4">
        {list.map((destination) => {
          const busy = favorites.pending.has(destination.id)
          return (
            <li key={destination.id} className="group flex flex-col gap-3">
              <button
                type="button"
                onClick={() => onOpen(destination)}
                className="block overflow-hidden rounded-[1rem] text-left"
              >
                <CoverPhoto destination={destination} small className="aspect-[4/3] w-full" />
                <span className="sr-only">Open {destination.name} on the map</span>
              </button>
              <div className="flex items-start gap-2">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-extrabold text-navy">
                    {destination.name}
                  </span>
                  <span className="block truncate text-sm text-ink-muted">
                    {destination.country}
                  </span>
                </span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void favorites.toggle(destination).catch(() => undefined)}
                  className="flex size-9 shrink-0 items-center justify-center rounded-full text-brand ring-1 ring-ink/10 hover:bg-brand-soft disabled:opacity-60"
                >
                  <HeartIcon className="size-4.5" />
                  <span className="sr-only">Save {destination.name}</span>
                </button>
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

export function SavedPage({
  onOpenDestination,
  onExplore,
}: {
  onOpenDestination: (destination: Destination) => void
  onExplore: () => void
}) {
  const { status, openDialog } = useAuth()
  const favorites = useFavorites()
  const [category, setCategory] = useState<Category>('all')
  const items = useMemo(() => favorites.items ?? [], [favorites.items])
  const counts = (id: Category) => (id === 'all' || id === 'cities' ? items.length : 0)
  const active = CATEGORIES.find((item) => item.id === category) ?? CATEGORIES[0]

  let body: ReactNode
  if (
    status === 'checking' ||
    (status === 'signed-in' && favorites.isLoading && favorites.items === null)
  ) {
    body = (
      <div aria-hidden="true" className="grid grid-cols-2 gap-5 lg:grid-cols-4">
        {[0, 1, 2, 3].map((index) => (
          <div
            key={index}
            className="aspect-[4/5] rounded-[1.25rem] bg-ink/6 motion-safe:animate-pulse"
          />
        ))}
      </div>
    )
  } else if (status === 'signed-out') {
    body = (
      <EmptyState
        icon={<BookmarkIcon className="size-7" />}
        title="Your travel collection"
        action={
          <button
            type="button"
            onClick={() => openDialog('sign-in', 'Sign in to see your saved destinations.')}
            className={primaryButton}
          >
            Sign in
          </button>
        }
      >
        Sign in to keep the places you love in one collection and turn them into trips.
      </EmptyState>
    )
  } else if (favorites.error !== null && favorites.items === null) {
    body = (
      <EmptyState
        tone="error"
        title="Your saved places could not be loaded"
        action={
          <button type="button" onClick={favorites.retry} className={secondaryButton}>
            Try again
          </button>
        }
      >
        {describeApiError(favorites.error).description}
      </EmptyState>
    )
  } else if (active !== undefined && !active.supported) {
    body = (
      <div className="flex flex-col gap-6">
        <ComingSoon>
          Saving {active.label.toLowerCase()} is coming soon. Today you can save cities: tap the
          heart on any destination in Explore.
        </ComingSoon>
        <button type="button" onClick={onExplore} className={`${secondaryButton} self-start`}>
          Explore destinations
          <ArrowRightIcon className="size-4" />
        </button>
      </div>
    )
  } else if (items.length === 0) {
    body = (
      <EmptyState
        icon={<HeartIcon className="size-7" />}
        title="Nothing saved yet"
        action={
          <button type="button" onClick={onExplore} className={primaryButton}>
            Explore destinations
            <ArrowRightIcon className="size-4" strokeWidth="2.6" />
          </button>
        }
      >
        Tap the heart on a destination to keep it here, then plan a trip around it.
      </EmptyState>
    )
  } else {
    body = (
      <ul className="grid grid-flow-dense grid-cols-1 gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">
        {items.map((destination, index) => (
          <li
            key={destination.id}
            className={`flex ${index === 0 && items.length >= 3 ? 'sm:col-span-2 sm:row-span-2' : ''}`}
          >
            <SavedItemCard
              destination={destination}
              featured={index === 0 && items.length >= 3}
              onOpen={() => onOpenDestination(destination)}
            />
          </li>
        ))}
      </ul>
    )
  }

  return (
    <PageShell label="Saved">
      <header className="mb-8 flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex flex-col gap-3">
          <Eyebrow>Your collection</Eyebrow>
          <h1
            id="dashboard-saved-title"
            tabIndex={-1}
            className="text-[2.6rem] leading-[1.02] font-extrabold tracking-[-0.035em] text-navy outline-none sm:text-[3.6rem]"
          >
            Saved
          </h1>
          <p className="max-w-xl text-lg text-ink-muted">
            The places that inspire your next journey, ready to become a trip.
          </p>
        </div>
        {status === 'signed-in' && favorites.items !== null && (
          <p className="flex items-baseline gap-2 text-ink-muted">
            <span className="text-[2.2rem] leading-none font-extrabold tracking-tight text-navy tabular-nums">
              {items.length}
            </span>
            {items.length === 1 ? 'saved place' : 'saved places'}
          </p>
        )}
      </header>

      {status === 'signed-in' && (
        <div
          role="group"
          aria-label="Category"
          className="no-scrollbar -mx-1 mb-10 flex gap-1 overflow-x-auto border-b border-ink/8 px-1 pb-4"
        >
          {CATEGORIES.map((item) => {
            const isActive = category === item.id
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={isActive}
                onClick={() => setCategory(item.id)}
                className={`inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full px-4 text-sm font-bold transition-colors ${
                  isActive ? 'bg-midnight text-white' : 'text-navy hover:bg-ink/5'
                }`}
              >
                {item.icon}
                {item.label}
                <span className={isActive ? 'text-white/70' : 'text-ink-muted'}>
                  {counts(item.id)}
                </span>
              </button>
            )
          })}
        </div>
      )}

      {body}
      {status === 'signed-in' && <Inspiration onOpen={onOpenDestination} />}
    </PageShell>
  )
}
