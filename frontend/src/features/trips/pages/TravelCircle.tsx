import { type CSSProperties, useEffect, useId, useRef, useState } from 'react'
import { ArrowRightIcon, CloseIcon, PlusIcon } from '../../../components/icons.tsx'
import { useAuth } from '../../auth/authContext.ts'
import { Avatar, TravelTogetherDialog } from '../sharing/TravelTogether.tsx'
import { useTravellers } from '../sharing/useTravellers.ts'
import { useTrips } from '../tripsContext.ts'
import { type Trip, formatTripDates, isTripOwner, tripStatus } from '../types.ts'
import { useReducedMotion } from './midnightMotion.ts'
import { RouteLine, StatusChip, TripPhoto } from './TripCard.tsx'
import './travelCircle.css'

/** You, on the left of the network (in the drawing's 360 × 220 box). */
const YOU = { x: 74, y: 112 }
/** The open seats a friend can take: an invitation not sent yet, not a person. */
const SEATS = [
  { x: 262, y: 44 },
  { x: 312, y: 122 },
  { x: 236, y: 190 },
]
/** Routes from you to each seat, then the faint links between the seats. */
const ROUTES = [
  'M74 112C128 46 196 34 262 44',
  'M74 112C160 100 238 104 312 122',
  'M74 112C120 176 176 196 236 190',
]
const LINKS = ['M262 44C300 64 314 92 312 122', 'M312 122C296 158 270 182 236 190']

/**
 * The journey network: you, joined by gold routes to open seats waiting for your friends.
 * The routes draw themselves once the section comes into view; then a soft light travels
 * along them. Decorative only (the section's text says what it is).
 */
function JourneyNetwork({ active }: { active: boolean }) {
  const { user } = useAuth()
  const percent = (value: number, of: number) => `${(value / of) * 100}%`
  return (
    <div aria-hidden="true" className={`ic-network ${active ? 'is-on' : ''}`}>
      <svg viewBox="0 0 360 220" className="absolute inset-0 size-full overflow-visible">
        <defs>
          <linearGradient id="ic-route" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#f3dfae" stopOpacity="0.95" />
            <stop offset="100%" stopColor="#c8a96e" stopOpacity="0.35" />
          </linearGradient>
          <radialGradient id="ic-halo">
            <stop offset="0%" stopColor="#e0c58c" stopOpacity="0.32" />
            <stop offset="100%" stopColor="#e0c58c" stopOpacity="0" />
          </radialGradient>
        </defs>
        {/* A faint globe behind the routes. */}
        <g className="ic-globe">
          <ellipse cx="190" cy="112" rx="168" ry="98" />
          <ellipse cx="190" cy="112" rx="112" ry="98" />
          <ellipse cx="190" cy="112" rx="52" ry="98" />
          <path d="M22 112h336M40 62h300M40 162h300" />
        </g>
        <circle cx={YOU.x} cy={YOU.y} r="58" fill="url(#ic-halo)" />
        {LINKS.map((d, index) => (
          <path
            key={d}
            d={d}
            pathLength={1}
            className="ic-link"
            style={{ '--ic-delay': `${0.9 + index * 0.15}s` } as CSSProperties}
          />
        ))}
        {ROUTES.map((d, index) => (
          <g key={d}>
            <path
              d={d}
              pathLength={1}
              className="ic-route"
              style={{ '--ic-delay': `${0.15 + index * 0.18}s` } as CSSProperties}
            />
            <path
              d={d}
              pathLength={1}
              className="ic-pulse"
              style={{ '--ic-pulse-delay': `${1.6 + index * 1.3}s` } as CSSProperties}
            />
          </g>
        ))}
      </svg>

      <span
        className="ic-node ic-you"
        style={{ left: percent(YOU.x, 360), top: percent(YOU.y, 220) }}
      >
        {user !== null ? (
          <Avatar
            member={{ displayName: user.displayName, avatarUrl: user.avatarUrl, role: 'owner' }}
            className="size-14 text-sm"
          />
        ) : (
          <span className="ic-you-dot" />
        )}
      </span>
      {SEATS.map((seat, index) => (
        <span
          key={`${seat.x}-${seat.y}`}
          className="ic-node ic-seat"
          style={
            {
              left: percent(seat.x, 360),
              top: percent(seat.y, 220),
              '--ic-delay': `${0.55 + index * 0.18}s`,
            } as CSSProperties
          }
        >
          <PlusIcon className="size-4" strokeWidth="2.4" />
        </span>
      ))}
    </div>
  )
}

/** Shows a dialog modally while it is mounted, and gives the focus back when it closes. */
function useModal() {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    if (dialog === null) return
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    dialog.showModal()
    return () => {
      dialog.close()
      opener?.focus()
    }
  }, [])
  return ref
}

/** "Which trip?": the user's own trips (only an owner can invite), next ones first. */
function TripPicker({
  trips,
  onPick,
  onClose,
}: {
  trips: Trip[]
  onPick: (tripId: string) => void
  onClose: () => void
}) {
  const ref = useModal()
  const id = useId()
  return (
    <dialog
      ref={ref}
      aria-labelledby={`${id}-title`}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
      className="tt-dialog mj-root m-auto max-h-[calc(100dvh-1.5rem)] w-[min(34rem,calc(100vw-1.5rem))] overflow-y-auto overscroll-contain rounded-[1.75rem] p-0"
    >
      <div className="relative flex flex-col gap-6 p-6 sm:p-8">
        <button
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 flex size-10 items-center justify-center rounded-full text-[#9AAAC0] hover:bg-white/10 hover:text-[#F4F7FC]"
        >
          <CloseIcon className="size-5" />
          <span className="sr-only">Close</span>
        </button>
        <div className="flex flex-col gap-2 pr-10">
          <p className="text-[0.68rem] font-extrabold tracking-[0.28em] text-[#FF9A52] uppercase">
            Travel circle
          </p>
          <h2
            id={`${id}-title`}
            className="mt-display text-[2rem] leading-none font-medium text-[#F4F7FC]"
          >
            Which <span className="mt-italic text-[#FFB27A]">journey?</span>
          </h2>
          <p className="text-sm leading-6 text-[#9AAAC0]">
            Choose the trip your friends join. Each invitation is a private link to one trip.
          </p>
        </div>
        <ul className="flex flex-col gap-2.5">
          {trips.map((trip) => (
            <li key={trip.id}>
              <button
                type="button"
                onClick={() => onPick(trip.id)}
                className="tc-pick group flex w-full items-center gap-4 rounded-[1.25rem] p-2.5 pr-4 text-left"
              >
                <TripPhoto
                  trip={trip}
                  className="relative size-16 shrink-0 rounded-2xl sm:size-[4.5rem]"
                  imageClassName="mt-card-img"
                />
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="mt-display truncate text-[1.2rem] leading-tight text-[#F4F7FC]">
                    {trip.name}
                  </span>
                  <span className="truncate text-[0.7rem] font-extrabold tracking-[0.14em] text-[#FFD2AD] uppercase">
                    <RouteLine trip={trip} max={3} />
                  </span>
                  <span className="text-xs text-[#9AAAC0]">{formatTripDates(trip)}</span>
                </span>
                <span className="hidden sm:block">
                  <StatusChip status={tripStatus(trip)} />
                </span>
                <ArrowRightIcon
                  className="size-5 shrink-0 text-[#9AAAC0] transition-transform group-hover:translate-x-1 group-hover:text-[#FFB27A]"
                  strokeWidth="2.2"
                />
              </button>
            </li>
          ))}
        </ul>
      </div>
    </dialog>
  )
}

/** The trip's own Share & Invite panel (TravelTogetherDialog), with its travellers. */
function InviteFor({ trip, onClose }: { trip: Trip; onClose: () => void }) {
  const travellers = useTravellers(trip)
  return <TravelTogetherDialog trip={trip} travellers={travellers} onClose={onClose} />
}

/**
 * TRAVEL CIRCLE on My Trips: invite friends to one of your trips. The button opens the
 * existing invitation flow (POST /trips/:id/invitations through TravelTogetherDialog); with
 * several trips of your own it asks which one first. Only a trip's owner can invite, so
 * shared trips are not offered; without a trip of your own it leads to planning one.
 */
export function TravelCircle({ trips, onCreate }: { trips: Trip[]; onCreate: () => void }) {
  const context = useTrips()
  const sectionRef = useRef<HTMLElement>(null)
  const reducedMotion = useReducedMotion()
  const [ready, setReady] = useState(reducedMotion)
  const [step, setStep] = useState<{ kind: 'pick' } | { kind: 'invite'; tripId: string } | null>(
    null,
  )
  const own = trips.filter((trip) => isTripOwner(trip) && tripStatus(trip) !== 'completed')
  const ownAll = own.length > 0 ? own : trips.filter(isTripOwner)
  const only = ownAll.length === 1 ? ownAll[0] : undefined
  const inviting =
    step?.kind === 'invite'
      ? (context.items?.find((trip) => trip.id === step.tripId && isTripOwner(trip)) ?? null)
      : null
  const shared = trips.length - trips.filter(isTripOwner).length

  // Without motion, or without IntersectionObserver, the section is revealed at once. Set during
  // render rather than in an effect; once revealed it stays revealed (ready never goes back).
  if (!ready && (reducedMotion || typeof IntersectionObserver === 'undefined')) setReady(true)

  useEffect(() => {
    const section = sectionRef.current
    if (section === null || ready) return

    let observer: IntersectionObserver | null = null
    try {
      observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting && entry.intersectionRatio >= 0.12)) {
            setReady(true)
            observer?.disconnect()
          }
        },
        { rootMargin: '0px 0px -8% 0px', threshold: 0.12 },
      )
      observer.observe(section)
    } catch {
      observer?.disconnect()
      // The observer could not start: reveal anyway (queued, as the effect body may not set state).
      queueMicrotask(() => setReady(true))
    }
    return () => observer?.disconnect()
  }, [ready, reducedMotion])

  function invite() {
    if (only !== undefined) setStep({ kind: 'invite', tripId: only.id })
    else setStep({ kind: 'pick' })
  }

  return (
    <section
      ref={sectionRef}
      data-ready={ready ? '' : undefined}
      aria-labelledby="travel-circle-title"
      className="ic-surface"
    >
      <span aria-hidden="true" className="ic-light" />
      <JourneyNetwork active={ready} />
      <div className="ic-copy">
        <h2 id="travel-circle-title" className="ic-title">
          {only !== undefined ? (
            <>
              Invite friends to <em>{only.name}</em>
            </>
          ) : (
            <>
              Invite friends <em>along</em>
            </>
          )}
        </h2>
        {ownAll.length > 0 ? (
          <>
            <p className="ic-lead">
              {only !== undefined
                ? 'One private link: they join as editors or viewers, and you can withdraw it any time.'
                : `Choose one of your ${ownAll.length} trips, then share a private link: friends join as editors or viewers.`}
            </p>
            <button type="button" onClick={invite} className="ic-invite">
              <PeopleIcon />
              Invite friends
              <ArrowRightIcon className="ic-invite-arrow size-4" strokeWidth="2.4" />
            </button>
          </>
        ) : (
          <>
            <p className="ic-lead">
              {shared > 0
                ? 'Only a trip’s owner can invite friends to it. Plan a trip of your own and your circle can join it.'
                : 'Plan a trip first: then invite your friends to it with a private link.'}
            </p>
            <button type="button" onClick={onCreate} className="ic-invite">
              <PlusIcon className="size-4" strokeWidth="2.6" />
              Plan a trip
            </button>
          </>
        )}
      </div>

      {step?.kind === 'pick' && (
        <TripPicker
          trips={ownAll}
          onPick={(tripId) => setStep({ kind: 'invite', tripId })}
          onClose={() => setStep(null)}
        />
      )}
      {inviting !== null && <InviteFor trip={inviting} onClose={() => setStep(null)} />}
    </section>
  )
}

function PeopleIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="size-5"
    >
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20c.6-3.4 3.3-5.5 6.5-5.5s5.9 2.1 6.5 5.5" />
      <path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18.5 14.9c1.6.8 2.7 2.5 3 5.1" />
    </svg>
  )
}
