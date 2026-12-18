import { type FormEvent, useEffect, useEffectEvent, useState } from 'react'
import { initialsOf, useAuth } from '../auth/authContext.ts'
import { type ApiError, toApiError } from '../../lib/api/client.ts'
import {
  type MemberRole,
  type TripMembers,
  changeMemberRole,
  fetchMembers,
  inviteMember,
  removeMember,
  revokeInvitation,
} from './planApi.ts'
import { describePlanError } from './planErrors.ts'
import type { TripRole } from './types.ts'

const ROLE_HELP: Record<MemberRole, string> = {
  EDITOR: 'can change the plan',
  VIEWER: 'can only look',
}

function Person({
  name,
  detail,
  children,
}: {
  name: string
  detail: string
  children?: React.ReactNode
}) {
  return (
    <li className="flex items-center gap-3 rounded-2xl bg-white p-3 ring-1 ring-ink/10">
      <span
        aria-hidden="true"
        className="flex size-10 shrink-0 items-center justify-center rounded-full bg-brand-soft text-sm font-extrabold text-navy"
      >
        {initialsOf(name)}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-bold text-navy">{name}</span>
        <span className="block truncate text-xs text-ink-muted">{detail}</span>
      </span>
      {children}
    </li>
  )
}

/**
 * Who is on the trip. The owner invites people by e-mail (they see the invitation after
 * signing in with that address), changes roles and removes members; members can leave.
 */
export function PeoplePanel({
  tripId,
  role,
  onLeave,
}: {
  tripId: string
  role: TripRole
  onLeave: () => void
}) {
  const { withToken, user } = useAuth()
  const [people, setPeople] = useState<TripMembers | null>(null)
  const [error, setError] = useState<ApiError | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [email, setEmail] = useState('')
  const [inviteRole, setInviteRole] = useState<MemberRole>('EDITOR')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ tone: 'error' | 'info'; text: string } | null>(null)
  const isOwner = role === 'OWNER'

  const load = useEffectEvent((signal: AbortSignal) =>
    withToken((token) => fetchMembers(token, tripId, signal)),
  )
  useEffect(() => {
    const controller = new AbortController()
    load(controller.signal).then(
      (next) => {
        setPeople(next)
        setError(null)
      },
      (caught: unknown) => {
        if (!controller.signal.aborted) setError(toApiError(caught))
      },
    )
    return () => controller.abort()
  }, [tripId, attempt])

  async function run(
    action: (token: string) => Promise<unknown>,
    conflict?: string,
    done?: string,
  ) {
    setBusy(true)
    setMessage(null)
    try {
      await withToken(action)
      if (done !== undefined) setMessage({ tone: 'info', text: done })
      return true
    } catch (caught) {
      setMessage({ tone: 'error', text: describePlanError(toApiError(caught), conflict) })
      return false
    } finally {
      setBusy(false)
      setAttempt((value) => value + 1)
    }
  }

  async function invite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const address = email.trim()
    if (address === '') return
    const ok = await run(
      (token) => inviteMember(token, tripId, address, inviteRole),
      'This person is already on the trip or already invited.',
      `Invitation sent to ${address}. They will see it on their dashboard after signing in with this e-mail.`,
    )
    if (ok) setEmail('')
  }

  if (error !== null) {
    return (
      <p role="alert" className="text-sm text-rose-900">
        {describePlanError(error)}
      </p>
    )
  }
  if (people === null)
    return <p className="animate-pulse text-sm text-ink-muted">Loading people…</p>

  return (
    <div className="flex flex-col gap-4">
      {message !== null && (
        <p
          role={message.tone === 'error' ? 'alert' : 'status'}
          className={`rounded-xl px-3 py-2 text-sm font-semibold ${message.tone === 'error' ? 'bg-rose-50 text-rose-900 ring-1 ring-rose-200' : 'bg-emerald-50 text-emerald-900 ring-1 ring-emerald-200'}`}
        >
          {message.text}
        </p>
      )}

      <section aria-labelledby="people-members" className="flex flex-col gap-2">
        <h3 id="people-members" className="text-sm font-black tracking-wide uppercase">
          On this trip
        </h3>
        <ul className="flex flex-col gap-2">
          <Person
            name={people.owner.displayName}
            detail={`Owner${people.owner.email ? ` · ${people.owner.email}` : ''}`}
          />
          {people.members.map((member) => (
            <Person
              key={member.userId}
              name={member.displayName}
              detail={`${member.role === 'EDITOR' ? 'Editor' : 'Viewer'} · ${ROLE_HELP[member.role]}${member.email ? ` · ${member.email}` : ''}`}
            >
              {isOwner && (
                <>
                  <label className="sr-only" htmlFor={`role-${member.userId}`}>
                    Role of {member.displayName}
                  </label>
                  <select
                    id={`role-${member.userId}`}
                    value={member.role}
                    disabled={busy}
                    onChange={(event) =>
                      void run((token) =>
                        changeMemberRole(
                          token,
                          tripId,
                          member.userId,
                          event.target.value as MemberRole,
                        ),
                      )
                    }
                    className="h-9 rounded-xl border border-ink/15 bg-white px-2 text-sm"
                  >
                    <option value="EDITOR">Editor</option>
                    <option value="VIEWER">Viewer</option>
                  </select>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      if (window.confirm(`Remove ${member.displayName} from this trip?`)) {
                        void run((token) => removeMember(token, tripId, member.userId))
                      }
                    }}
                    className="h-9 rounded-full px-3 text-sm font-bold text-rose-800 hover:bg-rose-50"
                  >
                    Remove
                  </button>
                </>
              )}
              {!isOwner && member.userId === user?.id && (
                <button
                  type="button"
                  onClick={onLeave}
                  className="h-9 rounded-full px-3 text-sm font-bold text-rose-800 hover:bg-rose-50"
                >
                  Leave
                </button>
              )}
            </Person>
          ))}
        </ul>
        {people.members.length === 0 && (
          <p className="text-sm text-ink-muted">
            {isOwner ? 'Invite friends to plan this trip together.' : 'No other members yet.'}
          </p>
        )}
      </section>

      {isOwner && (
        <>
          <section
            aria-labelledby="people-invite"
            className="flex flex-col gap-2 rounded-3xl bg-white/70 p-4 ring-1 ring-ink/10"
          >
            <h3 id="people-invite" className="text-sm font-black tracking-wide uppercase">
              Invite someone
            </h3>
            <form
              onSubmit={(event) => void invite(event)}
              className="grid gap-2 sm:grid-cols-[1fr_9rem_auto]"
            >
              <label className="sr-only" htmlFor="invite-email">
                E-mail address
              </label>
              <input
                id="invite-email"
                type="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="friend@example.com"
                className="h-10 rounded-xl border border-ink/15 bg-white px-3 text-sm focus:border-navy focus:outline-none"
              />
              <label className="sr-only" htmlFor="invite-role">
                Role
              </label>
              <select
                id="invite-role"
                value={inviteRole}
                onChange={(event) => setInviteRole(event.target.value as MemberRole)}
                className="h-10 rounded-xl border border-ink/15 bg-white px-2 text-sm"
              >
                <option value="EDITOR">Editor</option>
                <option value="VIEWER">Viewer</option>
              </select>
              <button
                type="submit"
                disabled={busy}
                className="h-10 rounded-full bg-accent px-5 text-sm font-bold text-white hover:bg-accent-strong disabled:opacity-50"
              >
                Invite
              </button>
            </form>
            <p className="text-xs text-ink-muted">
              Editors can add stops, notes and photos. Viewers can only look and download the PDF.
            </p>
          </section>

          {people.invitations.length > 0 && (
            <section aria-labelledby="people-pending" className="flex flex-col gap-2">
              <h3 id="people-pending" className="text-sm font-black tracking-wide uppercase">
                Waiting for an answer
              </h3>
              <ul className="flex flex-col gap-2">
                {people.invitations.map((invitation) => (
                  <Person
                    key={invitation.id}
                    name={invitation.email}
                    detail={`Invited as ${invitation.role === 'EDITOR' ? 'editor' : 'viewer'}`}
                  >
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void run((token) => revokeInvitation(token, tripId, invitation.id))
                      }
                      className="h-9 rounded-full px-3 text-sm font-bold text-rose-800 hover:bg-rose-50"
                    >
                      Cancel invitation
                    </button>
                  </Person>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  )
}
