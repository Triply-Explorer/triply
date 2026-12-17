import { useEffect, useEffectEvent, useState } from 'react'
import { toApiError } from '../../lib/api/client.ts'
import { useAuth } from '../auth/authContext.ts'
import { type MyInvitation, answerInvitation, fetchMyInvitations } from './planApi.ts'
import { describePlanError } from './planErrors.ts'
import { useTrips } from './tripsContext.ts'

const SHORT = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })

/**
 * Trip invitations sent to the signed-in user's e-mail, at the top of the dashboard. Renders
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
      data-earth-obstacle=""
      className="glass pointer-events-auto rounded-[1.6rem] p-4 shadow-card ring-2 ring-brand/40 sm:p-5"
    >
      <h2 id="dashboard-invitations-title" className="text-xl font-extrabold text-navy">
        Trip invitations
      </h2>
      {message !== null && (
        <p role="alert" className="mt-2 text-sm text-rose-900">
          {message}
        </p>
      )}
      <ul className="mt-3 flex flex-col gap-2.5">
        {items.map((invitation) => (
          <li
            key={invitation.id}
            className="flex flex-col gap-2 rounded-2xl bg-white p-3 ring-1 ring-ink/10"
          >
            <p className="text-sm text-navy">
              <strong>{invitation.invitedBy.displayName}</strong> invited you to{' '}
              <strong>{invitation.trip.name}</strong> as{' '}
              {invitation.role === 'EDITOR' ? 'an editor' : 'a viewer'}.
            </p>
            <p className="text-xs text-ink-muted">
              {SHORT.format(new Date(`${invitation.trip.startDate}T00:00:00Z`))} –{' '}
              {SHORT.format(new Date(`${invitation.trip.endDate}T00:00:00Z`))}
              {invitation.trip.cities.length > 0 && ` · ${invitation.trip.cities.join(' → ')}`}
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void answer(invitation, true)}
                className="h-9 rounded-full bg-accent px-4 text-sm font-bold text-white hover:bg-accent-strong disabled:opacity-50"
              >
                Accept
              </button>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void answer(invitation, false)}
                className="h-9 rounded-full px-4 text-sm font-bold text-navy ring-1 ring-ink/15 hover:bg-sky-light disabled:opacity-50"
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
