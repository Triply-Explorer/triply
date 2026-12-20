import { ApiError, apiGet, apiSend } from '../../../lib/api/client.ts'
import { isRecord } from '../../../lib/api/guards.ts'
import { asTrip } from '../api.ts'
import type { Trip, TripRole } from '../types.ts'

/**
 * Shared trips (api-contract §7.6): travellers and invitation links. The invitation token is
 * only ever sent in a JSON body, never in a URL, and never written to the console.
 */

export type InvitationRole = Exclude<TripRole, 'owner'>
export type InvitationStatus = 'pending' | 'accepted' | 'revoked' | 'expired'

export interface TripMember {
  userId: string
  displayName: string
  avatarUrl: string | null
  role: TripRole
  joinedAt: string
}

export interface TripInvitation {
  id: string
  role: InvitationRole
  status: InvitationStatus
  createdAt: string
  expiresAt: string
  acceptedAt: string | null
  revokedAt: string | null
  acceptedBy: { displayName: string } | null
}

export interface InvitationPreview {
  trip: {
    name: string
    startDate: string
    endDate: string
    destinations: { name: string; country: string; countryCode: string }[]
  }
  role: InvitationRole
  invitedBy: { displayName: string }
  expiresAt: string
}

const isString = (value: unknown): value is string => typeof value === 'string'
const isNullableString = (value: unknown): value is string | null =>
  value === null || isString(value)
const isRole = (value: unknown): value is TripRole =>
  value === 'owner' || value === 'editor' || value === 'viewer'
const isInvitationRole = (value: unknown): value is InvitationRole =>
  value === 'editor' || value === 'viewer'

function isMember(value: unknown): value is TripMember {
  return (
    isRecord(value) &&
    isString(value.userId) &&
    isString(value.displayName) &&
    isNullableString(value.avatarUrl) &&
    isRole(value.role) &&
    isString(value.joinedAt)
  )
}

function isInvitation(value: unknown): value is TripInvitation {
  return (
    isRecord(value) &&
    isString(value.id) &&
    isInvitationRole(value.role) &&
    (value.status === 'pending' ||
      value.status === 'accepted' ||
      value.status === 'revoked' ||
      value.status === 'expired') &&
    isString(value.createdAt) &&
    isString(value.expiresAt) &&
    isNullableString(value.acceptedAt) &&
    isNullableString(value.revokedAt) &&
    (value.acceptedBy === null ||
      (isRecord(value.acceptedBy) && isString(value.acceptedBy.displayName)))
  )
}

function isPreview(value: unknown): value is InvitationPreview {
  if (!isRecord(value) || !isRecord(value.trip) || !isRecord(value.invitedBy)) return false
  const trip = value.trip
  return (
    isString(trip.name) &&
    isString(trip.startDate) &&
    isString(trip.endDate) &&
    Array.isArray(trip.destinations) &&
    trip.destinations.every(
      (item) =>
        isRecord(item) &&
        isString(item.name) &&
        isString(item.country) &&
        isString(item.countryCode),
    ) &&
    isInvitationRole(value.role) &&
    isString(value.invitedBy.displayName) &&
    isString(value.expiresAt)
  )
}

const unexpected = (what: string) =>
  new ApiError('invalid-response', `The server sent ${what} in an unexpected format`)

const tripPath = (tripId: string) => `/trips/${encodeURIComponent(tripId)}`

/** GET /trips/:tripId/members: owner first. Any traveller may read it. */
export async function fetchMembers(
  token: string,
  tripId: string,
  signal?: AbortSignal,
): Promise<TripMember[]> {
  const { data } = await apiGet(`${tripPath(tripId)}/members`, { token, signal })
  if (!Array.isArray(data) || !data.every(isMember)) throw unexpected('travellers')
  return data
}

/** DELETE /trips/:tripId/members/:userId (owner only, 204). */
export async function removeMember(token: string, tripId: string, userId: string): Promise<void> {
  await apiSend('DELETE', `${tripPath(tripId)}/members/${encodeURIComponent(userId)}`, { token })
}

/** POST /trips/:tripId/leave (editor or viewer, 204). */
export async function leaveTrip(token: string, tripId: string): Promise<void> {
  await apiSend('POST', `${tripPath(tripId)}/leave`, { token })
}

/** GET /trips/:tripId/invitations (owner only): newest first, never a token. */
export async function fetchInvitations(
  token: string,
  tripId: string,
  signal?: AbortSignal,
): Promise<TripInvitation[]> {
  const { data } = await apiGet(`${tripPath(tripId)}/invitations`, { token, signal })
  if (!Array.isArray(data) || !data.every(isInvitation)) throw unexpected('invitations')
  return data
}

/**
 * POST /trips/:tripId/invitations (owner only). The token comes back this one time; the
 * caller turns it into a link and keeps it in memory only.
 */
export async function createInvitation(
  token: string,
  tripId: string,
  role: InvitationRole,
): Promise<{ invitation: TripInvitation; inviteToken: string }> {
  const { data } = await apiSend('POST', `${tripPath(tripId)}/invitations`, {
    token,
    body: { role },
  })
  if (!isInvitation(data)) throw unexpected('an invitation')
  const { token: inviteToken, ...invitation } = data as TripInvitation & { token?: unknown }
  if (!isString(inviteToken)) throw unexpected('an invitation')
  return { invitation, inviteToken }
}

/** DELETE /trips/:tripId/invitations/:invitationId (owner only, 204; twice is fine). */
export async function revokeInvitation(
  token: string,
  tripId: string,
  invitationId: string,
): Promise<void> {
  await apiSend('DELETE', `${tripPath(tripId)}/invitations/${encodeURIComponent(invitationId)}`, {
    token,
  })
}

/** POST /invitations/preview: public, no sign-in. The token travels in the body. */
export async function previewInvitation(inviteToken: string): Promise<InvitationPreview> {
  const { data } = await apiSend('POST', '/invitations/preview', { body: { token: inviteToken } })
  if (!isPreview(data)) throw unexpected('an invitation')
  return data
}

/** POST /invitations/accept: joins the trip; returns it with the new role. */
export async function acceptInvitation(token: string, inviteToken: string): Promise<Trip> {
  const { data } = await apiSend('POST', '/invitations/accept', {
    token,
    body: { token: inviteToken },
  })
  return asTrip(data)
}

/** Why an invitation cannot be used, in plain words (no codes, no token). */
export function describeInvitationError(error: ApiError): { title: string; text: string } {
  if (error.kind === 'network') {
    return {
      title: 'Connection problem',
      text: 'We could not reach TRIPLY. Check your connection and try again.',
    }
  }
  if (error.status === 410 && error.code === 'INVITATION_EXPIRED') {
    return {
      title: 'This invitation has expired',
      text: 'Invitations are valid for a limited time. Ask the person who invited you for a new link.',
    }
  }
  if (error.status === 410) {
    return {
      title: 'This invitation can no longer be used',
      text: 'It was already accepted or the trip owner withdrew it. Ask them for a new link if you still want to join.',
    }
  }
  if (error.status === 404 || error.status === 400) {
    return {
      title: 'We could not find this invitation',
      text: 'The link may be incomplete or the trip may have been deleted. Check that you copied the whole link.',
    }
  }
  if (error.status === 409) {
    return {
      title: 'You are already on this trip',
      text: 'This trip is already in your trips. Open My Trips to find it.',
    }
  }
  if (error.status === 429) {
    return {
      title: 'Too many attempts',
      text: 'Please wait a few minutes and try the link again.',
    }
  }
  if (error.status === 401) {
    return { title: 'Your session has ended', text: 'Sign in again to accept the invitation.' }
  }
  return {
    title: 'Something went wrong',
    text: 'The invitation could not be opened right now. Please try again in a moment.',
  }
}
