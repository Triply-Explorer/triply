import { useEffect, useId, useRef, useState } from 'react'
import { CheckIcon, CloseIcon } from '../../../components/icons.tsx'
import { type ApiError, toApiError } from '../../../lib/api/client.ts'
import { initialsOf, useAuth } from '../../auth/authContext.ts'
import { describeTripError } from '../api.ts'
import { mjGlassButton, mjPrimary, mjSmallGlassButton } from '../pages/midnightUi.tsx'
import { useTrips } from '../tripsContext.ts'
import { ROLE_HINT, ROLE_LABEL, type Trip, isTripOwner } from '../types.ts'
import {
  type InvitationRole,
  type TripInvitation,
  type TripMember,
  createInvitation,
  leaveTrip,
  removeMember,
  revokeInvitation,
} from './api.ts'
import { inviteLink } from './inviteLink.ts'
import type { Travellers } from './useTravellers.ts'
import { RoleChip } from './RoleChip.tsx'
import './sharing.css'

const dayFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' })

/** A traveller's photo or initials. */
export function Avatar({
  member,
  size = 'md',
  className = '',
}: {
  member: Pick<TripMember, 'displayName' | 'avatarUrl' | 'role'>
  size?: 'sm' | 'md'
  className?: string
}) {
  const box = size === 'sm' ? 'size-9 text-[0.7rem]' : 'size-11 text-xs'
  const ring =
    member.role === 'owner'
      ? 'ring-[#FFB27A]/70'
      : member.role === 'editor'
        ? 'ring-[#9CC8FF]/55'
        : 'ring-white/35'
  return (
    <span
      className={`flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#F47721]/20 font-extrabold text-[#FFD2AD] ring-2 ${box} ${ring} ${className}`}
    >
      {member.avatarUrl !== null ? (
        <img src={member.avatarUrl} alt="" className="size-full object-cover" />
      ) : (
        initialsOf(member.displayName)
      )}
    </span>
  )
}

/** Copies text; falls back to selecting the field when the clipboard is not available. */
async function copyText(text: string, field: HTMLInputElement | null): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    field?.select()
    return false
  }
}

function InviteSection({
  trip,
  invitations,
  onChanged,
  onError,
}: {
  trip: Trip
  invitations: TripInvitation[] | null
  onChanged: () => void
  onError: (error: ApiError) => void
}) {
  const { withToken } = useAuth()
  const id = useId()
  const [role, setRole] = useState<InvitationRole>('editor')
  const [busy, setBusy] = useState<string | null>(null)
  // The new link lives only here, in memory, until the panel closes.
  const [created, setCreated] = useState<{ link: string; role: InvitationRole } | null>(null)
  const [copied, setCopied] = useState<'copied' | 'select' | null>(null)
  const linkRef = useRef<HTMLInputElement>(null)
  const pending = (invitations ?? []).filter((item) => item.status === 'pending')

  async function create() {
    if (busy !== null) return
    setBusy('create')
    setCopied(null)
    try {
      const { inviteToken } = await withToken((token) => createInvitation(token, trip.id, role))
      setCreated({ link: inviteLink(inviteToken), role })
      onChanged()
    } catch (caught) {
      onError(toApiError(caught))
    } finally {
      setBusy(null)
    }
  }

  async function revoke(invitation: TripInvitation) {
    if (busy !== null) return
    setBusy(invitation.id)
    try {
      await withToken((token) => revokeInvitation(token, trip.id, invitation.id))
      onChanged()
    } catch (caught) {
      onError(toApiError(caught))
    } finally {
      setBusy(null)
    }
  }

  async function copy() {
    if (created === null) return
    const ok = await copyText(created.link, linkRef.current)
    setCopied(ok ? 'copied' : 'select')
    if (ok) window.setTimeout(() => setCopied(null), 2600)
  }

  return (
    <section aria-labelledby={`${id}-invite`} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h3 id={`${id}-invite`} className="text-lg font-extrabold tracking-tight">
          Invite friends
        </h3>
        <p className="text-sm leading-6 text-[#9AAAC0]">
          Create a private link and send it to one person. It works once and expires in 7 days.
        </p>
      </div>

      <fieldset className="grid grid-cols-1 gap-2 min-[440px]:grid-cols-2">
        <legend className="sr-only">They can</legend>
        {(['editor', 'viewer'] as const).map((value) => (
          <label
            key={value}
            className={`tt-option flex cursor-pointer flex-col gap-1 rounded-2xl px-4 py-3 ${
              role === value ? 'tt-option-on' : ''
            }`}
          >
            <span className="flex items-center gap-2">
              <input
                type="radio"
                name={`${id}-role`}
                value={value}
                checked={role === value}
                onChange={() => setRole(value)}
                className="accent-[#F47721]"
              />
              <span className="text-sm font-bold">{ROLE_LABEL[value]}</span>
            </span>
            <span className="pl-6 text-xs leading-5 text-[#9AAAC0]">{ROLE_HINT[value]}</span>
          </label>
        ))}
      </fieldset>

      <button
        type="button"
        onClick={() => void create()}
        disabled={busy !== null}
        className={`${mjPrimary} self-start`}
      >
        {busy === 'create' ? 'Creating link…' : `Create ${ROLE_LABEL[role].toLowerCase()} link`}
      </button>

      {created !== null && (
        <div className="tt-link enter-fade flex flex-col gap-2.5 rounded-2xl p-4" role="status">
          <p className="flex items-center gap-2 text-sm font-bold text-[#F4F7FC]">
            <CheckIcon className="size-4 text-emerald-300" strokeWidth="2.8" />
            Your {ROLE_LABEL[created.role].toLowerCase()} link is ready
          </p>
          <div className="flex flex-col gap-2 min-[440px]:flex-row">
            <label htmlFor={`${id}-link`} className="sr-only">
              Invitation link
            </label>
            <input
              id={`${id}-link`}
              ref={linkRef}
              readOnly
              value={created.link}
              onFocus={(event) => event.currentTarget.select()}
              className="h-11 min-w-0 flex-1 rounded-full bg-black/30 px-4 font-mono text-xs text-[#E3E9F2] ring-1 ring-white/12 outline-none focus:ring-[#F47721]/70"
            />
            <button type="button" onClick={() => void copy()} className={mjSmallGlassButton}>
              {copied === 'copied' ? (
                <>
                  <CheckIcon className="size-4 text-emerald-300" strokeWidth="2.8" />
                  Copied
                </>
              ) : (
                'Copy link'
              )}
            </button>
          </div>
          <p className="text-xs leading-5 text-[#9AAAC0]" aria-live="polite">
            {copied === 'select'
              ? 'Copying is blocked here: the link is selected, copy it with your keyboard.'
              : 'Anyone who opens this link first can join, so send it only to the person you invite. It is shown only now.'}
          </p>
        </div>
      )}

      {pending.length > 0 && (
        <div className="flex flex-col gap-2">
          <p className="text-[0.65rem] font-extrabold tracking-[0.22em] text-[#9AAAC0] uppercase">
            Open invitations · {pending.length}
          </p>
          <ul className="flex flex-col gap-1.5">
            {pending.map((invitation) => (
              <li
                key={invitation.id}
                className="flex items-center gap-3 rounded-2xl bg-white/[0.04] px-3.5 py-2.5 ring-1 ring-white/8"
              >
                <RoleChip role={invitation.role} />
                <span className="min-w-0 flex-1 truncate text-xs text-[#9AAAC0]">
                  Link · expires {dayFormat.format(new Date(invitation.expiresAt))}
                </span>
                <button
                  type="button"
                  onClick={() => void revoke(invitation)}
                  disabled={busy !== null}
                  className="h-9 shrink-0 rounded-full px-3 text-xs font-bold text-[#FFB4B4] hover:bg-rose-500/15 disabled:opacity-50"
                >
                  {busy === invitation.id ? 'Withdrawing…' : 'Withdraw'}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}

/**
 * "Travel together": who is on the trip and what they may do. The owner invites with a
 * private link and removes travellers; editors and viewers can leave. The buttons follow the
 * role, the server decides: a refused action (403/404) is explained and the view refreshed.
 */
export function TravelTogetherDialog({
  trip,
  travellers,
  onClose,
}: {
  trip: Trip
  travellers: Travellers
  onClose: () => void
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const id = useId()
  const { user, withToken } = useAuth()
  const trips = useTrips()
  const owner = isTripOwner(trip)
  const [confirm, setConfirm] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const { members, invitations, reload } = travellers

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog === null) return
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    dialog.showModal()
    return () => {
      dialog.close()
      opener?.focus()
    }
  }, [])

  /** A refused action: say why and bring the trip (and its role) up to date. */
  function refused(apiError: ApiError) {
    setError(describeTripError(apiError))
    if (apiError.status === 403) void trips.refresh(trip.id).catch(() => undefined)
    if (apiError.status === 404) {
      trips.forget(trip.id)
      onClose()
      return
    }
    reload()
  }

  async function run(key: string, action: () => Promise<void>) {
    if (busy !== null) return
    setBusy(key)
    setError(null)
    try {
      await action()
    } catch (caught) {
      refused(toApiError(caught))
    } finally {
      setBusy(null)
    }
  }

  const remove = (member: TripMember) =>
    run(member.userId, async () => {
      await withToken((token) => removeMember(token, trip.id, member.userId))
      setConfirm(null)
      reload()
    })

  const leave = () =>
    run('leave', async () => {
      await withToken((token) => leaveTrip(token, trip.id))
      // The trip leaves the list; its page then returns to My Trips by itself.
      onClose()
      trips.forget(trip.id)
    })

  return (
    <dialog
      ref={dialogRef}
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
      <div className="relative flex flex-col gap-7 p-6 sm:p-8">
        <button
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 flex size-10 items-center justify-center rounded-full text-[#9AAAC0] hover:bg-white/10 hover:text-[#F4F7FC]"
        >
          <CloseIcon className="size-5" />
          <span className="sr-only">Close</span>
        </button>

        <div className="flex flex-col gap-2 pr-10">
          <p className="flex items-center gap-3 text-[0.68rem] font-extrabold tracking-[0.3em] text-[#FFB27A] uppercase">
            <span aria-hidden="true" className="h-px w-8 bg-[#FFB27A]/70" />
            Travel together
          </p>
          <h2
            id={`${id}-title`}
            className="jr-display text-[1.9rem] leading-[1.02] font-semibold wrap-break-word"
          >
            {trip.name}
          </h2>
          <p className="flex flex-wrap items-center gap-2 text-sm text-[#9AAAC0]">
            You are <RoleChip role={trip.role} /> <span>{ROLE_HINT[trip.role]}.</span>
          </p>
        </div>

        {error !== null && (
          <p
            role="alert"
            className="rounded-2xl bg-rose-500/12 px-4 py-3 text-sm leading-6 text-[#FFD0D0] ring-1 ring-rose-400/25"
          >
            {error}
          </p>
        )}

        <section aria-labelledby={`${id}-people`} className="flex flex-col gap-3">
          <h3
            id={`${id}-people`}
            className="text-[0.65rem] font-extrabold tracking-[0.22em] text-[#9AAAC0] uppercase"
          >
            Travellers{members !== null ? ` · ${members.length}` : ''}
          </h3>
          {members === null ? (
            travellers.error !== null ? (
              <div className="flex flex-wrap items-center gap-3 text-sm text-[#FFD0D0]">
                {describeTripError(travellers.error)}
                <button type="button" onClick={reload} className={mjSmallGlassButton}>
                  Try again
                </button>
              </div>
            ) : (
              <div aria-hidden="true" className="flex flex-col gap-2">
                <div className="h-16 rounded-2xl bg-white/[0.04] motion-safe:animate-pulse" />
                <div className="h-16 rounded-2xl bg-white/[0.04] motion-safe:animate-pulse" />
              </div>
            )
          ) : (
            <ul className="flex flex-col gap-2">
              {members.map((member) => {
                const me = member.userId === user?.id
                const removable = owner && member.role !== 'owner'
                return (
                  <li
                    key={member.userId}
                    className="flex flex-wrap items-center gap-3 rounded-2xl bg-white/[0.04] px-3.5 py-3 ring-1 ring-white/8"
                  >
                    <Avatar member={member} />
                    <span className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="truncate text-[0.95rem] font-bold">
                        {member.displayName}
                        {me && <span className="font-normal text-[#9AAAC0]"> · you</span>}
                      </span>
                      <RoleChip role={member.role} className="self-start" />
                    </span>
                    {removable &&
                      (confirm === member.userId ? (
                        <span className="flex w-full items-center justify-end gap-2 min-[440px]:w-auto">
                          <button
                            type="button"
                            onClick={() => void remove(member)}
                            disabled={busy !== null}
                            className="h-9 rounded-full bg-rose-600 px-4 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-60"
                          >
                            {busy === member.userId ? 'Removing…' : 'Remove'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirm(null)}
                            className="h-9 rounded-full px-3 text-xs font-bold text-[#C9D3E1] hover:bg-white/10"
                          >
                            Keep
                          </button>
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirm(member.userId)}
                          className="h-9 rounded-full px-3 text-xs font-bold text-[#C9D3E1] hover:bg-white/10"
                        >
                          Remove
                          <span className="sr-only"> {member.displayName}</span>
                        </button>
                      ))}
                  </li>
                )
              })}
            </ul>
          )}
          {members !== null && members.length === 1 && (
            <p className="tt-empty rounded-2xl px-4 py-4 text-sm leading-6 text-[#C9D3E1]">
              {owner
                ? 'Just you so far. Journeys are better shared: invite a friend to plan the route with you, or to follow along.'
                : 'Only you are listed here right now.'}
            </p>
          )}
        </section>

        {owner ? (
          <InviteSection
            trip={trip}
            invitations={invitations}
            onChanged={reload}
            onError={refused}
          />
        ) : (
          <section className="flex flex-col gap-3 border-t border-white/8 pt-6">
            {confirm === 'leave' ? (
              <div role="group" aria-label="Confirm leaving" className="flex flex-col gap-3">
                <p className="text-sm leading-6 text-[#E3E9F2]">
                  Leave <strong>{trip.name}</strong>? It disappears from your trips. To come back
                  you will need a new invitation from its owner.
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void leave()}
                    disabled={busy !== null}
                    className="h-11 rounded-full bg-rose-600 px-5 text-sm font-bold text-white hover:bg-rose-700 disabled:opacity-60"
                  >
                    {busy === 'leave' ? 'Leaving…' : 'Leave trip'}
                  </button>
                  <button type="button" onClick={() => setConfirm(null)} className={mjGlassButton}>
                    Stay
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirm('leave')}
                className="h-11 self-start rounded-full px-4 text-sm font-bold text-[#FFB4B4] hover:bg-rose-500/15"
              >
                Leave trip
              </button>
            )}
          </section>
        )}
      </div>
    </dialog>
  )
}
