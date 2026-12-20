import { type ReactNode, useEffect, useState } from 'react'
import { ArrowRightIcon, CompassIcon } from '../../../components/icons.tsx'
import { type ApiError, toApiError } from '../../../lib/api/client.ts'
import { useAuth } from '../../auth/authContext.ts'
import { useDestinations } from '../../destinations/hooks/useDestinations.ts'
import { useDestinationPhotos } from '../../destinations/media.ts'
import { MidnightShell, PlaneGlyph, mjGlassButton, mjPrimary } from '../pages/midnightUi.tsx'
import { useTrips } from '../tripsContext.ts'
import { ROLE_HINT, ROLE_LABEL, formatTripDates } from '../types.ts'
import {
  type InvitationPreview,
  acceptInvitation,
  describeInvitationError,
  previewInvitation,
} from './api.ts'
import { clearInviteToken, readInviteToken } from './inviteLink.ts'
import { RoleChip } from './RoleChip.tsx'
import './sharing.css'

const longDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long' })

/** Errors after which the token is of no use any more (kept for retryable ones). */
const isFinal = (error: ApiError) =>
  error.status === 400 || error.status === 404 || error.status === 409 || error.status === 410

/** "expires in 3 days" / "expires today" / "expires tomorrow". */
function expiresIn(iso: string): string {
  const days = Math.floor((Date.parse(iso) - Date.now()) / 86_400_000)
  if (days <= 0) return 'expires today'
  if (days === 1) return 'expires tomorrow'
  return `expires in ${days} days`
}

/** The first city's photo, found by its name and country in the catalog. */
function CityPhoto({ city }: { city: { name: string; countryCode: string } }) {
  const search = useDestinations({ query: city.name, countryCode: city.countryCode, page: 1 })
  const match =
    search.data?.items.find(
      (item) => item.name === city.name && item.countryCode === city.countryCode,
    ) ?? null
  const photos = useDestinationPhotos(match?.id ?? null, match?.name)
  const photo = photos.data?.[0] ?? null
  if (photo === null) return null
  return (
    <>
      {photo.color !== null && (
        <div className="absolute inset-0" style={{ backgroundColor: photo.color }} />
      )}
      <img
        src={photo.url}
        alt=""
        decoding="async"
        className="tt-invite-photo enter-fade absolute inset-0 size-full object-cover"
        style={photo.position === null ? undefined : { objectPosition: photo.position }}
      />
    </>
  )
}

/** Behind the card: the trip's first city, or the night sky while there is none. */
function InviteBackdrop({ preview }: { preview: InvitationPreview | null }) {
  const first = preview?.trip.destinations[0] ?? null
  return (
    <div aria-hidden="true" className="absolute inset-0 overflow-hidden">
      <div className="absolute inset-0 bg-[radial-gradient(120%_90%_at_20%_10%,#1d2c47_0%,#080d19_65%)]" />
      {first !== null && <CityPhoto city={first} />}
      <div className="tt-invite-shade absolute inset-0" />
    </div>
  )
}

function Card({ children }: { children: ReactNode }) {
  return (
    <div className="tt-invite-card enter-fade-up relative w-full max-w-[34rem] rounded-[2rem] p-7 sm:p-10">
      {children}
    </div>
  )
}

function Eyebrow({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-center gap-3 text-[0.68rem] font-extrabold tracking-[0.3em] text-[#FFB27A] uppercase">
      <span aria-hidden="true" className="h-px w-8 bg-[#FFB27A]/70" />
      {children}
    </p>
  )
}

type Load =
  | { kind: 'loading' }
  | { kind: 'missing' }
  | { kind: 'ready'; preview: InvitationPreview }
  | { kind: 'failed'; error: ApiError }

/**
 * ?view=invite: where an invitation link lands. Signed out, only the public preview is read
 * (trip name, dates, cities, who invites, the role, until when); accepting needs an account,
 * so it asks to sign in first and continues here. Accepting opens the trip's journey.
 */
export function InvitePage({
  onOpenTrip,
  onMyTrips,
  onExplore,
}: {
  onOpenTrip: (tripId: string) => void
  onMyTrips: () => void
  onExplore: () => void
}) {
  const { status, user, withToken, openDialog } = useAuth()
  const trips = useTrips()
  const [token, setToken] = useState<string | null>(() => readInviteToken())
  const [attempt, setAttempt] = useState(0)
  const [load, setLoad] = useState<Load>(() =>
    token === null ? { kind: 'missing' } : { kind: 'loading' },
  )
  const [accepting, setAccepting] = useState(false)
  const [acceptError, setAcceptError] = useState<ApiError | null>(null)

  // A link pasted into this tab while the page is open.
  useEffect(() => {
    const onInvite = () => {
      setToken(readInviteToken())
      setAcceptError(null)
      setAttempt((n) => n + 1)
    }
    window.addEventListener('triply:invite', onInvite)
    return () => window.removeEventListener('triply:invite', onInvite)
  }, [])

  useEffect(() => {
    if (token === null) return
    let live = true
    void Promise.resolve().then(() => live && setLoad({ kind: 'loading' }))
    previewInvitation(token).then(
      (preview) => {
        if (live) setLoad({ kind: 'ready', preview })
      },
      (caught: unknown) => {
        if (!live) return
        const error = toApiError(caught)
        if (isFinal(error)) clearInviteToken()
        setLoad({ kind: 'failed', error })
      },
    )
    return () => {
      live = false
    }
  }, [token, attempt])

  async function accept() {
    if (token === null || accepting) return
    setAccepting(true)
    setAcceptError(null)
    try {
      const trip = await withToken((accessToken) => acceptInvitation(accessToken, token))
      clearInviteToken()
      trips.adopt(trip)
      onOpenTrip(trip.id)
    } catch (caught) {
      const error = toApiError(caught)
      if (isFinal(error)) clearInviteToken()
      setAcceptError(error)
    } finally {
      setAccepting(false)
    }
  }

  const preview = load.kind === 'ready' ? load.preview : null
  const failure = acceptError ?? (load.kind === 'failed' ? load.error : null)
  const already = acceptError?.status === 409

  let body: ReactNode
  if (load.kind === 'missing') {
    body = (
      <Card>
        <div className="flex flex-col gap-5">
          <Eyebrow>Invitation</Eyebrow>
          <h1
            id="dashboard-trips-title"
            tabIndex={-1}
            className="jr-display text-[2.2rem] leading-[1.02] font-semibold outline-none"
          >
            Open your invitation link
          </h1>
          <p className="leading-7 text-[#C9D3E1]">
            This page shows a trip invitation when you open the full link someone sent you. For your
            privacy the invitation code is never kept in the address, so open the link again from
            the original message.
          </p>
          <div className="flex flex-wrap gap-2.5 pt-1">
            <button type="button" onClick={onMyTrips} className={mjPrimary}>
              Go to My Trips
            </button>
            <button type="button" onClick={onExplore} className={mjGlassButton}>
              <CompassIcon className="size-4" />
              Explore
            </button>
          </div>
        </div>
      </Card>
    )
  } else if (failure !== null && (load.kind === 'failed' || isFinal(failure))) {
    const message = describeInvitationError(failure)
    const retryable = !isFinal(failure)
    body = (
      <Card>
        <div role="alert" className="flex flex-col gap-5">
          <Eyebrow>Invitation</Eyebrow>
          <h1
            id="dashboard-trips-title"
            tabIndex={-1}
            className="jr-display text-[2.2rem] leading-[1.02] font-semibold outline-none"
          >
            {message.title}
          </h1>
          {preview !== null && (
            <p className="text-sm font-semibold text-[#FFD2AD]">{preview.trip.name}</p>
          )}
          <p className="leading-7 text-[#C9D3E1]">{message.text}</p>
          <div className="flex flex-wrap gap-2.5 pt-1">
            {retryable ? (
              <button
                type="button"
                onClick={() => {
                  setAcceptError(null)
                  setAttempt((n) => n + 1)
                }}
                className={mjPrimary}
              >
                Try again
              </button>
            ) : (
              <button type="button" onClick={onMyTrips} className={mjPrimary}>
                {already ? 'Open My Trips' : 'Go to My Trips'}
              </button>
            )}
            <button type="button" onClick={onExplore} className={mjGlassButton}>
              <CompassIcon className="size-4" />
              Explore
            </button>
          </div>
        </div>
      </Card>
    )
  } else if (preview === null) {
    body = (
      <Card>
        <div aria-hidden="true" className="flex flex-col gap-4">
          <div className="h-3 w-28 rounded-full bg-white/10" />
          <div className="h-12 w-4/5 rounded-2xl bg-white/10 motion-safe:animate-pulse" />
          <div className="h-4 w-1/2 rounded-full bg-white/8" />
          <div className="mt-4 h-12 w-48 rounded-full bg-white/10 motion-safe:animate-pulse" />
        </div>
        <p className="sr-only" role="status">
          Opening the invitation…
        </p>
      </Card>
    )
  } else {
    const stops = preview.trip.destinations
    body = (
      <Card>
        <div className="flex flex-col gap-6">
          <div className="flex flex-col gap-4">
            <Eyebrow>You are invited</Eyebrow>
            <p className="text-[0.95rem] text-[#C9D3E1]">
              <strong className="font-bold text-[#F4F7FC]">{preview.invitedBy.displayName}</strong>{' '}
              invites you to travel together
            </p>
            <h1
              id="dashboard-trips-title"
              tabIndex={-1}
              className="jr-display text-[clamp(2.3rem,7vw,3.4rem)] leading-[0.98] font-semibold wrap-break-word outline-none"
            >
              {preview.trip.name}
            </h1>
            <p className="text-sm font-semibold tracking-wide text-[#E3E9F2]">
              {formatTripDates(preview.trip)}
            </p>
            {stops.length > 0 && (
              <ol aria-label="Route" className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                {stops.slice(0, 6).map((stop, index) => (
                  <li key={`${stop.name}-${index}`} className="flex items-center gap-2.5">
                    {index > 0 && <PlaneGlyph className="size-3.5 text-[#FF9A52]" />}
                    <span className="jr-display text-lg text-[#F4F7FC]">{stop.name}</span>
                  </li>
                ))}
                {stops.length > 6 && <li className="text-[#9AAAC0]">+{stops.length - 6}</li>}
              </ol>
            )}
          </div>

          <dl className="grid grid-cols-1 gap-3 rounded-2xl bg-white/[0.04] p-4 ring-1 ring-white/8 min-[440px]:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <dt className="text-[0.62rem] font-extrabold tracking-[0.22em] text-[#9AAAC0] uppercase">
                You join as
              </dt>
              <dd className="flex flex-col gap-1.5">
                <RoleChip role={preview.role} className="self-start" />
                <span className="text-xs leading-5 text-[#9AAAC0]">{ROLE_HINT[preview.role]}</span>
              </dd>
            </div>
            <div className="flex flex-col gap-1.5">
              <dt className="text-[0.62rem] font-extrabold tracking-[0.22em] text-[#9AAAC0] uppercase">
                Invitation
              </dt>
              <dd className="flex flex-col gap-1.5">
                <span className="inline-flex items-center gap-2 self-start rounded-full bg-emerald-400/12 px-2.5 py-1 text-xs font-bold text-emerald-200 ring-1 ring-emerald-300/25">
                  <span aria-hidden="true" className="size-1.5 rounded-full bg-emerald-300" />
                  Valid · {expiresIn(preview.expiresAt)}
                </span>
                <span className="text-xs leading-5 text-[#9AAAC0]">
                  Until {longDate.format(new Date(preview.expiresAt))}, single use
                </span>
              </dd>
            </div>
          </dl>

          {acceptError !== null && (
            <p
              role="alert"
              className="rounded-2xl bg-rose-500/12 px-4 py-3 text-sm leading-6 text-[#FFD0D0] ring-1 ring-rose-400/25"
            >
              {describeInvitationError(acceptError).text}
            </p>
          )}

          {status === 'signed-in' ? (
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={() => void accept()}
                  disabled={accepting}
                  className={`${mjPrimary} h-13 px-7`}
                >
                  {accepting ? 'Joining…' : 'Accept invitation'}
                  {!accepting && <ArrowRightIcon className="size-4" strokeWidth="2.6" />}
                </button>
                <button type="button" onClick={onMyTrips} className={mjGlassButton}>
                  Not now
                </button>
              </div>
              <p className="text-xs text-[#9AAAC0]">
                Joining as <strong className="text-[#E3E9F2]">{user?.displayName}</strong> ·{' '}
                {ROLE_LABEL[preview.role].toLowerCase()} access
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  disabled={status === 'checking'}
                  onClick={() =>
                    openDialog(
                      'sign-in',
                      'Sign in to accept your invitation. You come right back here.',
                    )
                  }
                  className={`${mjPrimary} h-13 px-7`}
                >
                  Sign in to accept
                </button>
                <button
                  type="button"
                  disabled={status === 'checking'}
                  onClick={() =>
                    openDialog(
                      'register',
                      'Create your account to join the trip. You come right back here.',
                    )
                  }
                  className={mjGlassButton}
                >
                  Create an account
                </button>
              </div>
              <p className="text-xs text-[#9AAAC0]">
                You need a TRIPLY account to join. Nothing changes until you accept.
              </p>
            </div>
          )}
        </div>
      </Card>
    )
  }

  return (
    <MidnightShell label="Trip invitation">
      <InviteBackdrop preview={preview} />
      <div className="relative flex min-h-full items-center justify-center px-4 pt-28 pb-16 sm:px-8">
        {body}
      </div>
    </MidnightShell>
  )
}
