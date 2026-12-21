import { useEffect, useEffectEvent, useState } from 'react'
import { toApiError } from '../../lib/api/client.ts'
import { useAuth } from '../auth/authContext.ts'
import { type MyInvitation, answerInvitation, fetchMyInvitations } from './planApi.ts'
import { describePlanError } from './planErrors.ts'
import { useTrips } from './tripsContext.ts'

const SHORT = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })

/**
 * Trip invitations sent to the signed-in user's e-mail, at the top of My Trips. Renders
 * nothing when there are none. Accepting adds the trip to "My trips" and can open it.
 */
export function InvitationsCard({ onOpenTrip }: { onOpenTrip: (tripId: string) => void }) {
  const { status, user, withToken } = useAuth()
  const trips = useTrips()
  const [items, setItems] = useState<MyInvitation[]>([])
  const [attempt, setAttempt] = useState(0)
  const [busy, setBusy] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const userId = status === 'signed-in' ? (user?.id ?? null) : null

  const load = useEffectEvent((signal: AbortSignal) =>
    withToken((token) => fetchMyInvitations(token, signal)),
  )
  useEffect(() => {
    if (userId === null) return
    const controller = new AbortController()
    load(controller.signal).then(setItems, () => {
      // Invitations are optional extras on the dashboard: a failure just hides the card.
      if (!controller.signal.aborted) setItems([])
    })
    return () => controller.abort()
  }, [userId, attempt])

  async function answer(invitation: MyInvitation, accept: boolean) {
    setBusy(invitation.id)
    setMessage(null)
    try {
      await withToken((token) => answerInvitation(token, invitation.id, accept))
      trips.retry()
      if (accept) onOpenTrip(invitation.trip.id)
    } catch (caught) {
      setMessage(describePlanError(toApiError(caught), 'This invitation was already answered.'))
    } finally {
      setBusy(null)
      setAttempt((value) => value + 1)
    }
  }

  if (userId === null || items.length === 0) return null

  return (
    <section
      aria-labelledby="dashboard-invitations-title"
      className="flex flex-col gap-4 rounded-[1.4rem] border border-[var(--ja-line)] bg-white/[0.04] p-5 sm:p-6"
    >
      <div className="flex flex-col gap-1.5">
        <p className="ja-eyebrow">Waiting for you</p>
        <h2
          id="dashboard-invitations-title"
          className="ja-serif text-[clamp(1.5rem,2.6vw,2rem)] leading-none"
        >
          Trip <em>invitations</em>
        </h2>
      </div>
      {message !== null && (
        <p role="alert" className="text-sm text-[#FFB4A8]">
          {message}
        </p>
      )}
      <ul className="flex flex-col gap-3">
        {items.map((invitation) => (
          <li
            key={invitation.id}
            className="flex flex-col gap-3 rounded-2xl border border-[var(--ja-line)] p-4 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex min-w-0 flex-col gap-1">
              <p className="text-[0.95rem]">
                <strong>{invitation.invitedBy.displayName}</strong> invited you to{' '}
                <strong>{invitation.trip.name}</strong> as{' '}
                {invitation.role === 'EDITOR' ? 'an editor' : 'a viewer'}.
              </p>
              <p className="ja-muted text-sm">
                {SHORT.format(new Date(`${invitation.trip.startDate}T00:00:00Z`))} –{' '}
                {SHORT.format(new Date(`${invitation.trip.endDate}T00:00:00Z`))}
                {invitation.trip.cities.length > 0 && ` · ${invitation.trip.cities.join(' → ')}`}
              </p>
            </div>
            <div className="flex shrink-0 gap-2">
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void answer(invitation, true)}
                className="ja-button-gold disabled:opacity-50"
              >
                Accept
              </button>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void answer(invitation, false)}
                className="ja-button-ghost disabled:opacity-50"
              >
                Decline
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}
