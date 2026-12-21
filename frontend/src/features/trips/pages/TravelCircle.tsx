import { type CSSProperties, useEffect, useId, useRef, useState } from 'react'
import { ArrowRightIcon, CloseIcon, PlusIcon } from '../../../components/icons.tsx'
import { LogoEarth } from '../../../components/brand/Logo.tsx'
import { useAuth } from '../../auth/authContext.ts'
import { Avatar, TravelTogetherDialog } from '../sharing/TravelTogether.tsx'
import { useTravellers } from '../sharing/useTravellers.ts'
import { useTrips } from '../tripsContext.ts'
import { type Trip, formatTripDates, isTripOwner, tripStatus } from '../types.ts'
import { useInView } from './midnightMotion.ts'
import { PlaneGlyph, mjPrimary } from './midnightUi.tsx'
import { RouteLine, StatusChip, TripPhoto } from './TripCard.tsx'
import './travelCircle.css'

/** Where the travellers sit on the outer orbit (degrees, clockwise from the top). */
const OUTER = [18, 92, 160, 228, 300]
/** The light lines between them: around the circle, and from "you" across it. */
const LINKS: [number, number][] = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 4],
  [4, 0],
  [0, 2],
  [0, 3],
]

const onRing = (degrees: number, radius = 50): [number, number] => {
  const radians = (degrees * Math.PI) / 180
  return [radius * Math.sin(radians), -radius * Math.cos(radians)]
}

/** A traveller of the circle: a symbol, not a person (nobody is shown who is not real). */
function TravellerGlyph({ variant }: { variant: number }) {
  if (variant === 3) return <PlaneGlyph className="size-[55%] text-[#FFD2AD]" />
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="size-[52%]" fill="currentColor">
      <circle cx="12" cy="8" r="4" />
      <path d="M4 20.5c0-4.1 3.6-6.9 8-6.9s8 2.8 8 6.9c0 .3-.2.5-.5.5h-15a.5.5 0 0 1-.5-.5Z" />
    </svg>
  )
}

/**
 * The orbit: the TRIPLY Earth at the centre, travellers circling it on two orbits, joined
 * by thin amber light. It moves once when it comes into view and drifts a little further
 * while hovered, then rests: never a loop.
 */
function CircleOrbit() {
  const { user } = useAuth()
  const [ref, inView] = useInView<HTMLDivElement>()
  const points = OUTER.map((angle) => onRing(angle))
  return (
    <div
      ref={ref}
      aria-hidden="true"
      className={`tc-orbit relative mx-auto aspect-square w-full max-w-[19rem] sm:max-w-[23rem] ${inView ? 'tc-on' : ''}`}
    >
      <div className="tc-glow absolute inset-[12%] rounded-full" />
      <div className="tc-ring absolute inset-[6%] rounded-full" />
      <div className="tc-ring tc-ring-inner absolute inset-[27%] rounded-full" />

      {/* The inner orbit: two small lights. */}
      <div className="tc-spin-inner absolute inset-[27%]">
        {[70, 250].map((angle, index) => (
          <span
            key={angle}
            className="tc-seat absolute inset-0"
            style={{ '--a': `${angle}deg`, '--i': index + 5 } as CSSProperties}
          >
            <span className="tc-spark absolute top-0 left-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full" />
          </span>
        ))}
      </div>

      {/* The outer orbit: the travellers and the light between them. */}
      <div className="tc-spin absolute inset-[6%]">
        <svg viewBox="-50 -50 100 100" className="absolute inset-0 size-full overflow-visible">
          <defs>
            <linearGradient id="tc-line" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#FFB27A" stopOpacity="0.85" />
              <stop offset="100%" stopColor="#F47721" stopOpacity="0.25" />
            </linearGradient>
          </defs>
          {LINKS.map(([from, to], index) => {
            const [x1, y1] = points[from] ?? [0, 0]
            const [x2, y2] = points[to] ?? [0, 0]
            return (
              <line
                key={`${from}-${to}`}
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                pathLength={1}
                className={`tc-line ${index > 4 ? 'tc-line-cross' : ''}`}
                style={{ '--i': index } as CSSProperties}
              />
            )
          })}
        </svg>
        {OUTER.map((angle, index) => (
          <span
            key={angle}
            className="tc-seat absolute inset-0"
            style={{ '--a': `${angle}deg`, '--i': index } as CSSProperties}
          >
            <span className="tc-traveller absolute top-0 left-1/2">
              <span className="tc-pop">
                {index === 0 && user !== null ? (
                  <span className="tc-you block rounded-full">
                    <Avatar
                      member={{
                        displayName: user.displayName,
                        avatarUrl: user.avatarUrl,
                        role: 'owner',
                      }}
                      className="size-12 text-sm sm:size-14"
                    />
                  </span>
                ) : (
                  <span
                    className={`tc-symbol flex size-10 items-center justify-center rounded-full sm:size-11 ${index % 2 === 0 ? 'tc-symbol-warm' : ''}`}
                  >
                    <TravellerGlyph variant={index} />
                  </span>
                )}
              </span>
            </span>
          </span>
        ))}
      </div>

      <div className="absolute inset-0 flex items-center justify-center">
        <span className="tc-earth rounded-full">
          <LogoEarth className="size-24 sm:size-28" />
        </span>
      </div>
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

  function invite() {
    if (only !== undefined) setStep({ kind: 'invite', tripId: only.id })
    else setStep({ kind: 'pick' })
  }

  return (
    <section
      aria-labelledby="travel-circle-title"
      className="tc-surface mt-rise relative isolate grid items-center gap-8 overflow-hidden rounded-[2rem] px-6 py-10 sm:px-10 sm:py-12 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)] lg:gap-12 lg:px-14 lg:py-14"
    >
      <div aria-hidden="true" className="tc-stars pointer-events-none absolute inset-0 -z-10" />
      <CircleOrbit />
      <div className="flex flex-col items-start gap-5 text-left">
        <p className="flex items-center gap-3 text-[0.7rem] font-extrabold tracking-[0.3em] text-[#FF9A52] uppercase">
          <span aria-hidden="true" className="h-px w-8 bg-[#F47721]/70" />
          Travel circle
        </p>
        <h2
          id="travel-circle-title"
          className="mt-display text-[clamp(2.3rem,4.6vw,3.9rem)] leading-[0.98] font-medium tracking-[-0.015em] text-[#F4F7FC]"
        >
          Travel is better <span className="mt-italic text-[#FFB27A]">together.</span>
        </h2>
        <p className="max-w-md text-base leading-7 text-[#C9D3E1] sm:text-lg">
          Bring your travel circle into your next adventure.
        </p>
        {ownAll.length > 0 ? (
          <div className="flex flex-col items-start gap-3 pt-1">
            <button type="button" onClick={invite} className={`${mjPrimary} h-13 px-7`}>
              <PeopleIcon />
              Invite Friends
            </button>
            <p className="max-w-md text-sm leading-6 text-[#9AAAC0]">
              {only !== undefined ? (
                <>
                  A private link to{' '}
                  <span className="font-semibold text-[#F4F7FC]">{only.name}</span>: friends join as
                  editors or viewers, and you can withdraw it any time.
                </>
              ) : (
                <>
                  Choose one of your {ownAll.length} trips, then share a private link: friends join
                  as editors or viewers.
                </>
              )}
            </p>
          </div>
        ) : (
          <div className="tc-empty flex max-w-md flex-col items-start gap-3 rounded-[1.4rem] p-5">
            <p className="text-sm leading-6 text-[#C9D3E1]">
              {shared > 0
                ? 'Only a trip’s owner can invite friends to it. Plan a trip of your own and your circle can join it.'
                : 'Plan a trip first: then invite your friends to it with a private link.'}
            </p>
            <button type="button" onClick={onCreate} className={`${mjPrimary} h-11`}>
              <PlusIcon className="size-4" strokeWidth="2.6" />
              Plan a trip
            </button>
          </div>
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
