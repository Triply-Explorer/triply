import { useState } from 'react'
import { ArrowRightIcon, CalendarIcon, PinSolidIcon } from '../../../components/icons.tsx'
import { useAuth } from '../../auth/authContext.ts'
import { Avatar, CoverPhoto } from '../../dashboard/pageUi.tsx'
import { STATUS_LABEL, shareTrip, tripCountdown, tripDays, tripPlaceLine } from '../tripInsights.ts'
import { type Trip, formatTripDates, tripStatus } from '../types.ts'
import { tripCoverTransition } from './midnightMotion.ts'

const STATUS_TONE = {
  upcoming: 'bg-white/92 text-navy',
  ongoing: 'bg-brand-hover text-white',
  completed: 'bg-navy/75 text-white',
} as const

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

/** The share button with its own short feedback ("Copied"). */
export function ShareTripButton({ trip, className }: { trip: Trip; className: string }) {
  const [feedback, setFeedback] = useState<string | null>(null)
  async function share() {
    const result = await shareTrip(trip)
    setFeedback(result === 'copied' ? 'Summary copied' : result === 'shared' ? 'Shared' : null)
    if (result !== 'failed') window.setTimeout(() => setFeedback(null), 2400)
  }
  return (
    <button type="button" onClick={() => void share()} className={className}>
      <ShareIcon />
      <span aria-live="polite">{feedback ?? 'Share'}</span>
      <span className="sr-only"> {trip.name}</span>
    </button>
  )
}

/**
 * One trip as an editorial card: a large photo of its first city, the status over the photo,
 * then name, place, dates and the actions on the page surface below it.
 */
export function TripCard({
  trip,
  highlighted,
  onView,
}: {
  trip: Trip
  highlighted: boolean
  onView: () => void
}) {
  const { user } = useAuth()
  const status = tripStatus(trip)
  const first = trip.destinations[0]
  const days = tripDays(trip)

  return (
    <article
      data-trip-id={trip.id}
      className={`group flex w-full flex-col transition-[box-shadow] duration-700 ${
        highlighted
          ? 'rounded-[1.4rem] ring-4 ring-emerald-400/70 ring-offset-4 ring-offset-[#f6f8fb]'
          : ''
      }`}
    >
      <button
        type="button"
        onClick={onView}
        className="relative block overflow-hidden rounded-[1.25rem] text-left shadow-[0_24px_48px_-28px_rgb(7_29_64/0.55)]"
        style={tripCoverTransition(trip.id)}
      >
        <CoverPhoto
          destination={first === undefined ? null : { id: first.cityId, name: first.name }}
          className="aspect-[4/3] w-full"
        >
          <div className="absolute inset-0 bg-gradient-to-b from-black/25 via-transparent to-transparent" />
          <span
            className={`absolute top-3.5 left-3.5 rounded-full px-3 py-1 text-xs font-extrabold tracking-wide backdrop-blur ${STATUS_TONE[status]}`}
          >
            {STATUS_LABEL[status]}
          </span>
          <span className="absolute top-3.5 right-3.5 rounded-full bg-black/35 px-3 py-1 text-xs font-bold text-white backdrop-blur">
            {days} {days === 1 ? 'day' : 'days'}
          </span>
        </CoverPhoto>
        <span className="sr-only">View {trip.name}</span>
      </button>

      <div className="flex flex-1 flex-col gap-2 px-1 pt-4">
        <p className="flex items-center gap-1.5 text-[0.8rem] font-bold tracking-wide text-brand-text uppercase">
          <PinSolidIcon className="size-3.5 shrink-0" />
          <span className="truncate">{tripPlaceLine(trip)}</span>
        </p>
        <h3 className="line-clamp-2 text-[1.4rem] leading-tight font-extrabold tracking-tight text-navy">
          {trip.name}
        </h3>
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-muted">
          <CalendarIcon className="size-4 shrink-0 text-slate" strokeWidth="2.1" />
          <span className="font-semibold text-navy/85">{formatTripDates(trip)}</span>
          <span aria-hidden="true">·</span>
          <span>{tripCountdown(trip)}</span>
        </p>

        <div className="mt-auto flex items-center gap-2 border-t border-ink/8 pt-3.5">
          {user !== null && (
            <span className="flex -space-x-2" aria-label="Travellers">
              <Avatar name={user.displayName} url={user.avatarUrl} />
            </span>
          )}
          <span className="flex-1" />
          <ShareTripButton
            trip={trip}
            className="inline-flex h-10 items-center gap-1.5 rounded-full px-3.5 text-sm font-bold text-navy hover:bg-ink/5"
          />
          <button
            type="button"
            onClick={onView}
            className="inline-flex h-10 items-center gap-1.5 rounded-full bg-navy px-4 text-sm font-bold text-white transition-colors hover:bg-navy-soft"
          >
            View trip
            <ArrowRightIcon className="size-4" strokeWidth="2.6" />
            <span className="sr-only"> {trip.name}</span>
          </button>
        </div>
      </div>
    </article>
  )
}
