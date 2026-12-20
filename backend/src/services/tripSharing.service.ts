/**
 * Shared trips: travellers and invitation links (api-contract §7.6).
 *
 * - The owner (trips.user_id) invites with a link as editor or viewer. The link carries a
 *   random 256-bit token; only its SHA-256 hash is stored, and the token is returned once.
 * - An invitation is pending until it expires (7 days by default), is revoked by the owner or
 *   is accepted once. Accepting locks the invitation row, so of two concurrent accepts exactly
 *   one succeeds, and membership plus "accepted" are written in one transaction.
 * - Someone who already travels on the trip cannot accept (409) and the invitation stays usable.
 * - Tokens are never logged or echoed: errors carry fixed messages only.
 */
import { createHash, randomBytes } from 'node:crypto';
import { prisma } from '../config/database.js';
import { Prisma } from '../generated/prisma/client.js';
import type { Trip, TripRole } from '../types/trip.js';
import type {
  CreatedTripInvitation,
  InvitationPreview,
  InvitationRole,
  InvitationStatus,
  TripInvitation,
  TripMember,
} from '../types/tripSharing.js';
import { AppError } from '../utils/AppError.js';
import type { CreateInvitationBody } from '../validators/tripSharing.validators.js';
import { ANY_ROLE, OWNER_ONLY, authorizeTrip, findTrip } from './trip.service.js';

/** Pending invitations one trip may have at a time. */
export const MAX_PENDING_INVITATIONS = 20;

const iso = (column: Prisma.Sql) =>
  Prisma.sql`to_char(${column} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
const ymd = (column: Prisma.Sql) => Prisma.sql`to_char(${column}, 'YYYY-MM-DD')`;

const invitationNotFound = () => new AppError('Invitation not found', 404, 'RESOURCE_NOT_FOUND');
const memberNotFound = () => new AppError('Traveller not found', 404, 'RESOURCE_NOT_FOUND');

export function createInvitationToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: hashInvitationToken(token) };
}

export function hashInvitationToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

/** pending | accepted | revoked | expired, decided by PostgreSQL's clock. */
const STATUS = Prisma.sql`
  CASE WHEN i.accepted_at IS NOT NULL THEN 'accepted'
       WHEN i.revoked_at IS NOT NULL THEN 'revoked'
       WHEN i.expires_at <= now() THEN 'expired'
       ELSE 'pending' END`;

interface InvitationRow {
  id: string;
  role: 'EDITOR' | 'VIEWER';
  status: InvitationStatus;
  created_at: string;
  expires_at: string;
  accepted_at: string | null;
  revoked_at: string | null;
  accepted_by_name: string | null;
}

const INVITATION_COLUMNS = Prisma.sql`
  i.id, i.role::text AS role, ${STATUS} AS status,
  ${iso(Prisma.sql`i.created_at`)} AS created_at, ${iso(Prisma.sql`i.expires_at`)} AS expires_at,
  ${iso(Prisma.sql`i.accepted_at`)} AS accepted_at, ${iso(Prisma.sql`i.revoked_at`)} AS revoked_at,
  u.display_name AS accepted_by_name`;

const toRole = (role: 'EDITOR' | 'VIEWER'): InvitationRole => (role === 'EDITOR' ? 'editor' : 'viewer');

function toInvitation(row: InvitationRow): TripInvitation {
  return {
    id: row.id,
    role: toRole(row.role),
    status: row.status,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    acceptedAt: row.accepted_at,
    revokedAt: row.revoked_at,
    acceptedBy: row.accepted_by_name === null ? null : { displayName: row.accepted_by_name },
  };
}

/** Why a non-pending invitation cannot be previewed or accepted. */
function notPending(status: InvitationStatus): AppError | undefined {
  if (status === 'expired') return new AppError('This invitation has expired', 410, 'INVITATION_EXPIRED');
  if (status === 'accepted') return new AppError('This invitation has already been used', 410, 'INVITATION_NOT_PENDING');
  if (status === 'revoked') return new AppError('This invitation was revoked', 410, 'INVITATION_NOT_PENDING');
  return undefined;
}

/** POST /trips/:tripId/invitations (owner). The token is in this response only. */
export function createInvitation(userId: string, tripId: string, body: CreateInvitationBody): Promise<CreatedTripInvitation> {
  return prisma.$transaction(async (tx) => {
    await authorizeTrip(tx, userId, tripId, OWNER_ONLY, true);
    const pending = await tx.$queryRaw<{ n: number }[]>`
      SELECT count(*)::int AS n FROM trip_invites
      WHERE trip_id = ${tripId}::uuid AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > now()`;
    if ((pending[0]?.n ?? 0) >= MAX_PENDING_INVITATIONS) {
      throw new AppError(`A trip can have at most ${MAX_PENDING_INVITATIONS} open invitations`, 409, 'CONFLICT');
    }
    const { token, hash } = createInvitationToken();
    const role = body.role === 'editor' ? 'EDITOR' : 'VIEWER';
    const rows = await tx.$queryRaw<InvitationRow[]>`
      WITH i AS (
        INSERT INTO trip_invites (trip_id, created_by, role, token_hash, expires_at)
        VALUES (${tripId}::uuid, ${userId}::uuid, ${role}::trip_role, ${hash},
                now() + make_interval(days => ${body.expiresInDays}::int))
        RETURNING *
      )
      SELECT ${INVITATION_COLUMNS} FROM i LEFT JOIN users u ON u.id = i.accepted_by`;
    return { ...toInvitation(rows[0]!), token };
  });
}

/** GET /trips/:tripId/invitations (owner): newest first, any status, never a token. */
export async function listInvitations(userId: string, tripId: string): Promise<TripInvitation[]> {
  await authorizeTrip(prisma, userId, tripId, OWNER_ONLY);
  const rows = await prisma.$queryRaw<InvitationRow[]>`
    SELECT ${INVITATION_COLUMNS}
    FROM trip_invites i LEFT JOIN users u ON u.id = i.accepted_by
    WHERE i.trip_id = ${tripId}::uuid
    ORDER BY i.created_at DESC, i.id`;
  return rows.map(toInvitation);
}

/**
 * DELETE /trips/:tripId/invitations/:invitationId (owner). Revoking twice is fine; an
 * accepted invitation cannot be revoked (409): remove the traveller instead.
 */
export function revokeInvitation(userId: string, tripId: string, invitationId: string): Promise<void> {
  return prisma.$transaction(async (tx) => {
    await authorizeTrip(tx, userId, tripId, OWNER_ONLY, true);
    const rows = await tx.$queryRaw<{ accepted: boolean; revoked: boolean }[]>`
      SELECT accepted_at IS NOT NULL AS accepted, revoked_at IS NOT NULL AS revoked
      FROM trip_invites WHERE id = ${invitationId}::uuid AND trip_id = ${tripId}::uuid FOR UPDATE`;
    const row = rows[0];
    if (row === undefined) throw invitationNotFound();
    if (row.accepted) throw new AppError('This invitation has already been used', 409, 'CONFLICT');
    if (row.revoked) return;
    await tx.$executeRaw`UPDATE trip_invites SET revoked_at = now() WHERE id = ${invitationId}::uuid`;
  });
}

interface PreviewRow {
  trip_id: string;
  status: InvitationStatus;
  role: 'EDITOR' | 'VIEWER';
  expires_at: string;
  invited_by: string;
  name: string;
  start_date: string;
  end_date: string;
}

/**
 * POST /invitations/preview: what a pending invitation leads to. Unknown token → 404;
 * expired → 410 INVITATION_EXPIRED; used or revoked → 410 INVITATION_NOT_PENDING.
 * Shows the trip's name, dates and cities and the inviter's display name only.
 */
export async function previewInvitation(token: string): Promise<InvitationPreview> {
  const rows = await prisma.$queryRaw<PreviewRow[]>`
    SELECT t.id AS trip_id, ${STATUS} AS status, i.role::text AS role, ${iso(Prisma.sql`i.expires_at`)} AS expires_at,
           u.display_name AS invited_by, t.name,
           ${ymd(Prisma.sql`t.start_date`)} AS start_date, ${ymd(Prisma.sql`t.end_date`)} AS end_date
    FROM trip_invites i
    JOIN trips t ON t.id = i.trip_id
    JOIN users u ON u.id = i.created_by
    WHERE i.token_hash = ${hashInvitationToken(token)}`;
  const row = rows[0];
  if (row === undefined) throw invitationNotFound();
  const error = notPending(row.status);
  if (error !== undefined) throw error;
  const destinations = await prisma.$queryRaw<{ name: string; country: string; country_code: string }[]>`
    SELECT c.name, co.name AS country, c.country_code
    FROM trip_destinations d
    JOIN cities c ON c.id = d.city_id
    JOIN countries co ON co.code = c.country_code
    WHERE d.trip_id = ${row.trip_id}::uuid
    ORDER BY d.created_at, d.id`;
  return {
    trip: {
      name: row.name,
      startDate: row.start_date,
      endDate: row.end_date,
      destinations: destinations.map((d) => ({ name: d.name, country: d.country, countryCode: d.country_code })),
    },
    role: toRole(row.role),
    invitedBy: { displayName: row.invited_by },
    expiresAt: row.expires_at,
  };
}

/**
 * POST /invitations/accept: joins the trip with the invitation's role, atomically.
 * Locks the trip row, then the invitation row (the order every other trip change uses), and
 * checks the invitation again under the lock: of two concurrent accepts, or an accept and a
 * revoke, exactly one wins. Already on the trip → 409 and the invitation stays pending.
 */
export function acceptInvitation(userId: string, token: string): Promise<Trip> {
  const hash = hashInvitationToken(token);
  return prisma.$transaction(async (tx) => {
    const found = await tx.$queryRaw<{ trip_id: string }[]>`SELECT trip_id FROM trip_invites WHERE token_hash = ${hash}`;
    if (found[0] === undefined) throw invitationNotFound();
    const tripId = found[0].trip_id;
    const owners = await tx.$queryRaw<{ user_id: string }[]>`
      SELECT user_id FROM trips WHERE id = ${tripId}::uuid FOR UPDATE`;

    const rows = await tx.$queryRaw<{ id: string; trip_id: string; role: 'EDITOR' | 'VIEWER'; status: InvitationStatus }[]>`
      SELECT i.id, i.trip_id, i.role::text AS role, ${STATUS} AS status
      FROM trip_invites i WHERE i.token_hash = ${hash} FOR UPDATE`;
    const invitation = rows[0];
    // Gone meanwhile (trip deleted): the same answer as an unknown token.
    if (invitation === undefined || owners[0] === undefined) throw invitationNotFound();
    const error = notPending(invitation.status);
    if (error !== undefined) throw error;

    if (owners[0].user_id === userId) throw new AppError('You already travel on this trip', 409, 'CONFLICT');
    const joined = await tx.$queryRaw<{ user_id: string }[]>`
      INSERT INTO trip_members (trip_id, user_id, role, invite_id)
      VALUES (${tripId}::uuid, ${userId}::uuid, ${invitation.role}::trip_role, ${invitation.id}::uuid)
      ON CONFLICT (trip_id, user_id) DO NOTHING
      RETURNING user_id`;
    if (joined.length === 0) throw new AppError('You already travel on this trip', 409, 'CONFLICT');
    await tx.$executeRaw`
      UPDATE trip_invites SET accepted_at = now(), accepted_by = ${userId}::uuid WHERE id = ${invitation.id}::uuid`;
    return findTrip(tx, userId, tripId);
  });
}

interface MemberRow {
  user_id: string;
  display_name: string;
  avatar_url: string | null;
  role: TripRole;
  joined_at: string;
}

/** GET /trips/:tripId/members (any traveller): the owner first, then by joining time. No e-mails. */
export async function listMembers(userId: string, tripId: string): Promise<TripMember[]> {
  await authorizeTrip(prisma, userId, tripId, ANY_ROLE);
  const rows = await prisma.$queryRaw<MemberRow[]>`
    SELECT u.id AS user_id, u.display_name, u.avatar_url,
           CASE WHEN u.id = t.user_id THEN 'owner' ELSE lower(m.role::text) END AS role,
           ${iso(Prisma.sql`COALESCE(m.created_at, t.created_at)`)} AS joined_at
    FROM trips t
    JOIN users u ON u.id = t.user_id
      OR u.id IN (SELECT user_id FROM trip_members WHERE trip_id = t.id)
    LEFT JOIN trip_members m ON m.trip_id = t.id AND m.user_id = u.id
    WHERE t.id = ${tripId}::uuid
    ORDER BY (u.id = t.user_id) DESC, COALESCE(m.created_at, t.created_at), u.id`;
  return rows.map((row) => ({
    userId: row.user_id,
    displayName: row.display_name,
    avatarUrl: row.avatar_url,
    role: row.role,
    joinedAt: row.joined_at,
  }));
}

/** DELETE /trips/:tripId/members/:userId (owner): removes an editor or viewer. The owner stays. */
export function removeMember(userId: string, tripId: string, memberId: string): Promise<void> {
  return prisma.$transaction(async (tx) => {
    await authorizeTrip(tx, userId, tripId, OWNER_ONLY, true);
    if (memberId === userId) throw new AppError('The owner cannot be removed from the trip', 403, 'FORBIDDEN');
    const deleted = await tx.$executeRaw`
      DELETE FROM trip_members WHERE trip_id = ${tripId}::uuid AND user_id = ${memberId}::uuid AND role <> 'OWNER'`;
    if (deleted === 0) throw memberNotFound();
  });
}

/** POST /trips/:tripId/leave (editor or viewer). The owner cannot leave their own trip (403). */
export function leaveTrip(userId: string, tripId: string): Promise<void> {
  return prisma.$transaction(async (tx) => {
    const role = await authorizeTrip(tx, userId, tripId, ANY_ROLE, true);
    if (role === 'owner') throw new AppError('The owner cannot leave the trip; delete it instead', 403, 'FORBIDDEN');
    await tx.$executeRaw`DELETE FROM trip_members WHERE trip_id = ${tripId}::uuid AND user_id = ${userId}::uuid`;
  });
}
