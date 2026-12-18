/**
 * Trip members and invitations (api-contract §7.8). The owner invites by e-mail; the invited
 * user sees the invitation after signing in with that e-mail (no e-mail is sent) and accepts or
 * declines it. Accepting makes them a member with the invited role.
 */
import { prisma } from '../config/database.js';
import { Prisma } from '../generated/prisma/client.js';
import type {
  MemberRole,
  MyInvitation,
  TripInvitationDto,
  TripMemberDto,
  TripMembers,
} from '../types/collaboration.js';
import { AppError } from '../utils/AppError.js';
import type { InviteBody } from '../validators/collaboration.validators.js';
import { requireTripRole, touchTrip } from './tripAccess.js';

/** Members plus pending invitations of one trip. */
export const MAX_TRIP_PEOPLE = 20;

const iso = (column: Prisma.Sql) =>
  Prisma.sql`to_char(${column} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

const memberNotFound = () => new AppError('Member not found', 404, 'RESOURCE_NOT_FOUND');
const invitationNotFound = () => new AppError('Invitation not found', 404, 'RESOURCE_NOT_FOUND');

export async function getMembers(userId: string, tripId: string): Promise<TripMembers> {
  const role = await requireTripRole(prisma, userId, tripId, 'VIEWER');
  const isOwner = role === 'OWNER';
  const [owners, members, invitations] = await Promise.all([
    prisma.$queryRaw<{ user_id: string; display_name: string; email: string }[]>`
      SELECT u.id AS user_id, u.display_name, u.email FROM trips t JOIN users u ON u.id = t.user_id
      WHERE t.id = ${tripId}::uuid`,
    prisma.$queryRaw<{ user_id: string; display_name: string; email: string; role: MemberRole; joined_at: string }[]>`
      SELECT u.id AS user_id, u.display_name, u.email, m.role::text AS role, ${iso(Prisma.sql`m.created_at`)} AS joined_at
      FROM trip_members m JOIN users u ON u.id = m.user_id
      WHERE m.trip_id = ${tripId}::uuid
      ORDER BY m.created_at, u.id`,
    isOwner
      ? prisma.$queryRaw<{ id: string; email: string; role: MemberRole; created_at: string }[]>`
          SELECT id, email, role::text AS role, ${iso(Prisma.sql`created_at`)} AS created_at
          FROM trip_invitations WHERE trip_id = ${tripId}::uuid AND status = 'PENDING'
          ORDER BY created_at, id`
      : Promise.resolve([]),
  ]);
  const owner = owners[0]!;
  const withEmail = <T extends object>(person: T, email: string) => (isOwner ? { ...person, email } : person);
  return {
    owner: withEmail({ userId: owner.user_id, displayName: owner.display_name }, owner.email),
    members: members.map(
      (m): TripMemberDto =>
        withEmail({ userId: m.user_id, displayName: m.display_name, role: m.role, joinedAt: m.joined_at }, m.email),
    ),
    invitations: invitations.map(
      (i): TripInvitationDto => ({ id: i.id, email: i.email, role: i.role, createdAt: i.created_at }),
    ),
  };
}

/**
 * Invites an e-mail address to the trip (owner only). 409 when that person already owns or is
 * a member of the trip, already has a pending invitation, or the trip is full.
 */
export function inviteToTrip(userId: string, tripId: string, body: InviteBody): Promise<TripInvitationDto> {
  return prisma.$transaction(async (tx) => {
    await requireTripRole(tx, userId, tripId, 'OWNER', true);
    const [state] = await tx.$queryRaw<{ is_owner: boolean; is_member: boolean; is_pending: boolean; people: number }[]>`
      SELECT
        EXISTS (SELECT 1 FROM trips t JOIN users u ON u.id = t.user_id
                WHERE t.id = ${tripId}::uuid AND u.email = ${body.email}) AS is_owner,
        EXISTS (SELECT 1 FROM trip_members m JOIN users u ON u.id = m.user_id
                WHERE m.trip_id = ${tripId}::uuid AND u.email = ${body.email}) AS is_member,
        EXISTS (SELECT 1 FROM trip_invitations
                WHERE trip_id = ${tripId}::uuid AND email = ${body.email} AND status = 'PENDING') AS is_pending,
        (SELECT count(*)::int FROM trip_members WHERE trip_id = ${tripId}::uuid)
          + (SELECT count(*)::int FROM trip_invitations WHERE trip_id = ${tripId}::uuid AND status = 'PENDING') AS people`;
    if (state!.is_owner) throw new AppError('You already own this trip', 409, 'CONFLICT');
    if (state!.is_member) throw new AppError('This person is already a member of the trip', 409, 'CONFLICT');
    if (state!.is_pending) throw new AppError('This e-mail already has a pending invitation', 409, 'CONFLICT');
    if (state!.people >= MAX_TRIP_PEOPLE) {
      throw new AppError(`A trip can have at most ${MAX_TRIP_PEOPLE} members and invitations`, 409, 'CONFLICT');
    }
    const rows = await tx.$queryRaw<{ id: string; created_at: string }[]>`
      INSERT INTO trip_invitations (trip_id, email, role, invited_by)
      VALUES (${tripId}::uuid, ${body.email}, ${body.role}::trip_role, ${userId}::uuid)
      RETURNING id, ${iso(Prisma.sql`created_at`)} AS created_at`;
    return { id: rows[0]!.id, email: body.email, role: body.role, createdAt: rows[0]!.created_at };
  });
}

/** Withdraws a pending invitation (owner only). */
export function revokeInvitation(userId: string, tripId: string, invitationId: string): Promise<void> {
  return prisma.$transaction(async (tx) => {
    await requireTripRole(tx, userId, tripId, 'OWNER', true);
    const updated = await tx.$executeRaw`
      UPDATE trip_invitations SET status = 'REVOKED', responded_at = now()
      WHERE id = ${invitationId}::uuid AND trip_id = ${tripId}::uuid AND status = 'PENDING'`;
    if (updated === 0) throw invitationNotFound();
  });
}

/** Changes a member's role (owner only). */
export function changeMemberRole(userId: string, tripId: string, memberId: string, role: MemberRole): Promise<void> {
  return prisma.$transaction(async (tx) => {
    await requireTripRole(tx, userId, tripId, 'OWNER', true);
    const updated = await tx.$executeRaw`
      UPDATE trip_members SET role = ${role}::trip_role
      WHERE trip_id = ${tripId}::uuid AND user_id = ${memberId}::uuid`;
    if (updated === 0) throw memberNotFound();
    await touchTrip(tx, tripId);
  });
}

/** The owner removes a member, or a member leaves the trip (memberId = themselves). */
export function removeMember(userId: string, tripId: string, memberId: string): Promise<void> {
  return prisma.$transaction(async (tx) => {
    const role = await requireTripRole(tx, userId, tripId, 'VIEWER', true);
    if (role !== 'OWNER' && memberId.toLowerCase() !== userId.toLowerCase()) {
      throw new AppError('Only the trip owner can remove other members', 403, 'FORBIDDEN');
    }
    const deleted = await tx.$executeRaw`
      DELETE FROM trip_members WHERE trip_id = ${tripId}::uuid AND user_id = ${memberId}::uuid`;
    if (deleted === 0) throw memberNotFound();
    await touchTrip(tx, tripId);
  });
}

/** Pending invitations sent to the signed-in user's e-mail, newest first. */
export async function listMyInvitations(userId: string): Promise<MyInvitation[]> {
  const rows = await prisma.$queryRaw<
    {
      id: string;
      role: MemberRole;
      created_at: string;
      inviter_name: string;
      trip_id: string;
      trip_name: string;
      start_date: string;
      end_date: string;
      cities: string[];
    }[]
  >`
    SELECT i.id, i.role::text AS role, ${iso(Prisma.sql`i.created_at`)} AS created_at, inviter.display_name AS inviter_name,
           t.id AS trip_id, t.name AS trip_name,
           to_char(t.start_date, 'YYYY-MM-DD') AS start_date, to_char(t.end_date, 'YYYY-MM-DD') AS end_date,
           coalesce((SELECT array_agg(c.name ORDER BY d.position, d.created_at, d.id)
                     FROM trip_destinations d JOIN cities c ON c.id = d.city_id
                     WHERE d.trip_id = t.id), '{}') AS cities
    FROM users me
    JOIN trip_invitations i ON i.email = me.email AND i.status = 'PENDING'
    JOIN trips t ON t.id = i.trip_id
    JOIN users inviter ON inviter.id = i.invited_by
    WHERE me.id = ${userId}::uuid
    ORDER BY i.created_at DESC, i.id`;
  return rows.map((row) => ({
    id: row.id,
    role: row.role,
    createdAt: row.created_at,
    invitedBy: { displayName: row.inviter_name },
    trip: { id: row.trip_id, name: row.trip_name, startDate: row.start_date, endDate: row.end_date, cities: row.cities },
  }));
}

/**
 * Accepts or declines an invitation to the signed-in user's e-mail. 404 for an invitation to
 * someone else or one that is no longer pending. Accepting twice in parallel makes one member.
 */
export function respondToInvitation(userId: string, invitationId: string, accept: boolean): Promise<{ tripId: string }> {
  return prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ trip_id: string; role: MemberRole }[]>`
      SELECT i.trip_id, i.role::text AS role
      FROM trip_invitations i JOIN users me ON me.email = i.email
      WHERE i.id = ${invitationId}::uuid AND me.id = ${userId}::uuid AND i.status = 'PENDING'
      FOR UPDATE OF i`;
    const invitation = rows[0];
    if (invitation === undefined) throw invitationNotFound();
    await tx.$executeRaw`
      UPDATE trip_invitations SET status = ${accept ? 'ACCEPTED' : 'DECLINED'}::invitation_status, responded_at = now()
      WHERE id = ${invitationId}::uuid`;
    if (accept) {
      await tx.$executeRaw`
        INSERT INTO trip_members (trip_id, user_id, role)
        SELECT ${invitation.trip_id}::uuid, ${userId}::uuid, ${invitation.role}::trip_role
        WHERE NOT EXISTS (SELECT 1 FROM trips WHERE id = ${invitation.trip_id}::uuid AND user_id = ${userId}::uuid)
        ON CONFLICT (trip_id, user_id) DO UPDATE SET role = EXCLUDED.role`;
      await touchTrip(tx, invitation.trip_id);
    }
    return { tripId: invitation.trip_id };
  });
}
