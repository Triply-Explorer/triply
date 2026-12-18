/**
 * Who may do what with a trip (api-contract §7.8). The owner is trips.user_id; other users
 * reach a trip only through trip_members. Anyone else gets 404, exactly as if the trip did not
 * exist, so trip ids reveal nothing. A member without the needed role gets 403 FORBIDDEN.
 *
 *   VIEWER  read the trip, its itinerary and photos, download the PDF, leave the trip
 *   EDITOR  + change name and dates, cities, stops and photos
 *   OWNER   + delete the trip, manage members, invitations and the share link
 */
import { prisma } from '../config/database.js';
import { Prisma } from '../generated/prisma/client.js';
import { AppError } from '../utils/AppError.js';

export type Db = Prisma.TransactionClient | typeof prisma;
export type TripAccessRole = 'OWNER' | 'EDITOR' | 'VIEWER';

const RANK: Record<TripAccessRole, number> = { VIEWER: 0, EDITOR: 1, OWNER: 2 };

export const tripNotFound = () => new AppError('Trip not found', 404, 'RESOURCE_NOT_FOUND');

const FORBIDDEN_MESSAGE: Record<TripAccessRole, string> = {
  VIEWER: 'You do not have access to this trip',
  EDITOR: 'Only the owner and editors can change this trip',
  OWNER: 'Only the trip owner can do this',
};

/** SQL expression: the role of the user on trip row `t` (NULL without access). */
export const roleSql = (userId: string) => Prisma.sql`
  CASE WHEN t.user_id = ${userId}::uuid THEN 'OWNER'
       ELSE (SELECT m.role::text FROM trip_members m WHERE m.trip_id = t.id AND m.user_id = ${userId}::uuid)
  END`;

/** SQL condition: the user owns trip row `t` or is a member of it. */
export const canSeeSql = (userId: string) => Prisma.sql`
  (t.user_id = ${userId}::uuid
   OR EXISTS (SELECT 1 FROM trip_members m WHERE m.trip_id = t.id AND m.user_id = ${userId}::uuid))`;

export function hasRole(role: TripAccessRole, minimum: TripAccessRole): boolean {
  return RANK[role] >= RANK[minimum];
}

/**
 * The user's role on the trip, checked against `minimum`. With `lock` (inside a transaction)
 * the trip row stays locked until the transaction ends, so concurrent changes to the same trip
 * run one after another.
 */
export async function requireTripRole(
  db: Db,
  userId: string,
  tripId: string,
  minimum: TripAccessRole,
  lock = false,
): Promise<TripAccessRole> {
  const rows = lock
    ? await db.$queryRaw<{ role: TripAccessRole | null }[]>`
        SELECT ${roleSql(userId)} AS role FROM trips t WHERE t.id = ${tripId}::uuid FOR UPDATE OF t`
    : await db.$queryRaw<{ role: TripAccessRole | null }[]>`
        SELECT ${roleSql(userId)} AS role FROM trips t WHERE t.id = ${tripId}::uuid`;
  const role = rows[0]?.role ?? null;
  if (role === null) throw tripNotFound();
  if (!hasRole(role, minimum)) throw new AppError(FORBIDDEN_MESSAGE[minimum], 403, 'FORBIDDEN');
  return role;
}

export const touchTrip = (tx: Db, tripId: string) =>
  tx.$executeRaw`UPDATE trips SET updated_at = now() WHERE id = ${tripId}::uuid`;
