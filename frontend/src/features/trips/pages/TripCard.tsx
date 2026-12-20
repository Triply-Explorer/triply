import { type CSSProperties, useState } from 'react'
import { useDestinationPhotos } from '../../destinations/media.ts'
import { PhotoCredit } from '../../dashboard/DestinationPhoto.tsx'
import { STATUS_LABEL, shareTrip, tripCountdown, tripDays } from '../tripInsights.ts'
import { RoleChip } from '../sharing/RoleChip.tsx'
import {
  type Trip,
  type TripStatus,
  canEditTrip,
  formatTripDates,
  isTripOwner,
  tripStatus,
} from '../types.ts'
import { PlaneGlyph } from './midnightUi.tsx'

export function ShareIcon({ className = 'size-4' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d="M12 15V3M7.5 7.5 12 3l4.5 4.5M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" />
    </svg>
  )
}

function PencilIcon({ className = 'size-4' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4ZM13.5 6.5l4 4" />
    </svg>
  )
}

/**
 * The share button with its own short feedback ("Summary copied"). `compact`: a round icon
 * button (on a photo), the feedback shown in a small bubble beside it.
 */
export function ShareTripButton({
  trip,
  className,
  compact = false,
}: {
  trip: Trip
  className: string
  compact?: boolean
}) {
  const [feedback, setFeedback] = useState<string | null>(null)
  async function share() {
    const result = await shareTrip(trip)
    setFeedback(result === 'copied' ? 'Summary copied' : result === 'shared' ? 'Shared' : null)
    if (result !== 'failed') window.setTimeout(() => setFeedback(null), 2400)
  }
  if (compact) {
    return (
      <span className="relative flex">
        <button type="button" onClick={() => void share()} className={className}>
          <ShareIcon />
          <span className="sr-only">Share {trip.name}</span>
        </button>
        <span
          aria-live="polite"
          className={`mt-chip pointer-events-none absolute top-1/2 right-[calc(100%+0.4rem)] -translate-y-1/2 rounded-full px-2.5 py-1 text-[0.7rem] font-bold whitespace-nowrap text-white transition-opacity ${
            feedback === null ? 'opacity-0' : 'opacity-100'
          }`}
        >
          {feedback}
        </span>
      </span>
    )
  }
  return (
    <button type="button" onClick={() => void share()} className={className}>
      <ShareIcon />
      <span aria-live="polite">{feedback ?? 'Share'}</span>
      <span className="sr-only"> {trip.name}</span>
    </button>
  )
}

const STATUS_DOT: Record<TripStatus, string> = {
  upcoming: 'bg-[#FFB27A] shadow-[0_0_10px_2px_rgb(255_154_82/0.55)]',
  ongoing: 'bg-emerald-300 shadow-[0_0_10px_2px_rgb(110_231_183/0.6)] mt-live',
  completed: 'bg-white/55',
}

/** A trip's status as a small glass label with a coloured light. */
export function StatusChip({ status }: { status: TripStatus }) {
  return (
    <span className="mt-chip inline-flex h-8 items-center gap-2 rounded-full px-3 text-[0.72rem] font-extrabold tracking-[0.14em] text-white uppercase">
      <span aria-hidden="true" className={`size-1.5 rounded-full ${STATUS_DOT[status]}`} />
      {STATUS_LABEL[status]}
    </span>
  )
}

/** "Rome → Florence → Venice", or the first stops and "+3". */
export function RouteLine({ trip, max = 3 }: { trip: Trip; max?: number }) {
  const stops = trip.destinations
  if (stops.length === 0) {
    return <span className="text-white/70">No cities yet</span>
  }
  const shown = stops.slice(0, max)
  const rest = stops.length - shown.length
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
      {shown.map((stop, index) => (
        <span key={stop.id} className="flex items-center gap-2">
          {index > 0 && <PlaneGlyph className="size-3 shrink-0 text-[#FF9A52]" />}
          <span className="truncate">{stop.name}</span>
        </span>
      ))}
      {rest > 0 && <span className="text-white/60">+{rest}</span>}
    </span>
  )
}

/** A city photo filling its box (the caller positions it); the credit is TripPhotoCredit. */
export function TripPhoto({
  trip,
  className = '',
  imageClassName = '',
  style,
  large = false,
}: {
  trip: Trip
  className?: string
  imageClassName?: string
  style?: CSSProperties
  large?: boolean
}) {
  const first = trip.destinations[0]
  const photos = useDestinationPhotos(first?.cityId ?? null, first?.name)
  // The hero shows the city's second photo when there is one, so it differs from the card.
  const photo = (large ? photos.data?.[1] : undefined) ?? photos.data?.[0] ?? null
  return (
    <div
      data-trip-cover={trip.id}
      className={`overflow-hidden bg-[radial-gradient(120%_90%_at_20%_10%,#1d2c47_0%,#0c1424_60%)] ${className}`}
      style={{ ...style, ...(photo?.color ? { backgroundColor: photo.color } : null) }}
    >
      {photo !== null && (
        <img
          src={photo.url}
          alt=""
          loading={large ? 'eager' : 'lazy'}
          decoding="async"
          className={`absolute inset-0 size-full object-cover ${imageClassName}`}
          style={photo.position === null ? undefined : { objectPosition: photo.position }}
        />
      )}
      {photo === null && !photos.isLoading && (
        <div aria-hidden="true" className="mt-nophoto absolute inset-0" />
      )}
      {photos.isLoading && (
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-white/[0.04] motion-safe:animate-pulse"
        />
      )}
    </div>
  )
}

/**
 * The credit the photo's licence asks for (Unsplash guidelines / CC licences), kept apart
 * from the photo so its links stay clickable above a card's click layer.
 */
export function TripPhotoCredit({
  trip,
  large = false,
  className = '',
}: {
  trip: Trip
  /** The credit of the hero's photo (see TripPhoto). */
  large?: boolean
  className?: string
}) {
  const first = trip.destinations[0]
  const photos = useDestinationPhotos(first?.cityId ?? null, first?.name)
  const photo = (large ? photos.data?.[1] : undefined) ?? photos.data?.[0] ?? null
  if (photo === null) return null
  return (
    <div className={`text-white/70 [&_a]:pointer-events-auto ${className}`}>
      <PhotoCredit photo={photo} className="truncate" />
    </div>
  )
}

export type CardShape = 'feature' | 'tall' | 'wide' | 'portrait' | 'banner'

const TITLE_SIZE: Record<CardShape, string> = {
  feature: 'text-[clamp(1.9rem,3vw,2.75rem)]',
  banner: 'text-[clamp(1.9rem,3vw,2.75rem)]',
  tall: 'text-[clamp(1.6rem,2.3vw,2.1rem)]',
  wide: 'text-[1.6rem] sm:text-[1.75rem]',
  portrait: 'text-[1.6rem] sm:text-[1.7rem]',
}

const roundButton =
  'mt-chip mt-chip-button flex size-9 items-center justify-center rounded-full text-white'

/**
 * One trip in the collection: the photo of its first city fills the card, with the status,
 * the route, the name and the dates over it. The card opens the trip; Share and Edit sit as
 * small round buttons in the top corner, clear of the photo's subject and the title.
 */
export function TripCard({
  trip,
  shape,
  highlighted,
  coverNamed,
  onView,
  onEdit,
}: {
  trip: Trip
  shape: CardShape
  highlighted: boolean
  /** Carries the view-transition name (the card this trip was last opened from). */
  coverNamed: boolean
  onView: (cover: HTMLElement | null) => void
  onEdit: () => void
}) {
  const status = tripStatus(trip)
  const days = tripDays(trip)

  return (
    <article
      data-trip-id={trip.id}
      data-shape={shape}
      className={`mt-card group relative isolate flex size-full min-h-[22rem] flex-col justify-end overflow-hidden rounded-[1.6rem] sm:min-h-0 ${
        highlighted ? 'mt-card-highlight' : ''
      }`}
    >
      <TripPhoto
        trip={trip}
        className="absolute inset-0 -z-10"
        imageClassName="mt-card-img"
        style={coverNamed ? { viewTransitionName: `trip-${trip.id}` } : undefined}
      />
      <div
        aria-hidden="true"
        className="mt-card-shade pointer-events-none absolute inset-0 -z-10"
      />
      <div aria-hidden="true" className="mt-card-glow pointer-events-none absolute inset-0" />

      {/* The whole card opens the trip; the small buttons sit above this layer. */}
      <button
        type="button"
        onClick={(event) =>
          onView(
            event.currentTarget
              .closest('article')
              ?.querySelector<HTMLElement>('[data-trip-cover]') ?? null,
          )
        }
        className="absolute inset-0 z-10 rounded-[1.6rem] focus-visible:outline-offset-[-4px]"
      >
        <span className="sr-only">Open {trip.name}</span>
      </button>

      <div className="pointer-events-none absolute inset-x-4 top-4 z-20 flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-wrap gap-1.5">
          <StatusChip status={status} />
          <RoleChip role={trip.role} variant="photo" shared={!isTripOwner(trip)} />
        </div>
        <div className="pointer-events-auto flex items-center gap-1.5">
          <ShareTripButton trip={trip} compact className={roundButton} />
          {canEditTrip(trip) && (
            <button type="button" onClick={onEdit} className={roundButton}>
              <PencilIcon />
              <span className="sr-only">Edit {trip.name}</span>
            </button>
          )}
        </div>
      </div>

      <div className="pointer-events-none relative z-0 flex flex-col gap-2.5 p-5 pb-7 sm:p-6 sm:pb-8">
        <p className="text-[0.72rem] font-extrabold tracking-[0.2em] text-[#FFD2AD] uppercase">
          <RouteLine trip={trip} max={shape === 'portrait' ? 2 : 3} />
        </p>
        <h3
          className={`mt-display line-clamp-2 leading-[1.02] font-medium text-white ${TITLE_SIZE[shape]}`}
        >
          {trip.name}
        </h3>
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-white/80">
          <span className="font-semibold text-white">{formatTripDates(trip)}</span>
          <span aria-hidden="true" className="text-white/40">
            ·
          </span>
          <span>
            {days} {days === 1 ? 'day' : 'days'}
          </span>
          <span aria-hidden="true" className="text-white/40">
            ·
          </span>
          <span className="text-white/70">{tripCountdown(trip)}</span>
        </p>
      </div>
      <TripPhotoCredit
        trip={trip}
        className="pointer-events-none absolute right-0 bottom-0 z-20 max-w-[70%] px-3 pb-1.5 text-right"
      />
    </article>
  )
}
