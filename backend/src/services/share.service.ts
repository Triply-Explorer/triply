/**
 * Public read-only share links (api-contract §7.9). The owner creates a link; anyone with it
 * can see the trip, its itinerary and photos, and download the PDF, without an account. A trip
 * has at most one active link: creating a new one ends the old one, and the owner can end it.
 *
 * The token is 32 random bytes (base64url). Only its SHA-256 is stored, like refresh tokens,
 * so the database alone cannot reproduce a working link; the owner sees the token once.
 */
import { createHash, randomBytes } from 'node:crypto';
import { prisma } from '../config/database.js';
import { Prisma } from '../generated/prisma/client.js';
import type { CreatedShareLink, SharedTrip, ShareLinkStatus } from '../types/collaboration.js';
import { AppError } from '../utils/AppError.js';
import { SHARE_TOKEN_PATTERN } from '../validators/collaboration.validators.js';
import { type PhotoFile, getTripPhoto } from './photo.service.js';
import { requireTripRole } from './tripAccess.js';
import { readTripSnapshot } from './trip.service.js';

const linkNotFound = () => new AppError('This link is not valid or has been turned off', 404, 'RESOURCE_NOT_FOUND');

export const hashShareToken = (token: string) => createHash('sha256').update(token).digest('hex');

const iso = (column: Prisma.Sql) =>
  Prisma.sql`to_char(${column} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

export async function getShareLinkStatus(userId: string, tripId: string): Promise<ShareLinkStatus> {
  await requireTripRole(prisma, userId, tripId, 'OWNER');
  const rows = await prisma.$queryRaw<{ created_at: string }[]>`
    SELECT ${iso(Prisma.sql`created_at`)} AS created_at FROM trip_share_links
    WHERE trip_id = ${tripId}::uuid AND revoked_at IS NULL`;
  return { active: rows.length > 0, createdAt: rows[0]?.created_at ?? null };
}

/** Creates a new link (owner only); an earlier active link stops working. */
export function createShareLink(userId: string, tripId: string): Promise<CreatedShareLink> {
  return prisma.$transaction(async (tx) => {
    await requireTripRole(tx, userId, tripId, 'OWNER', true);
    await tx.$executeRaw`
      UPDATE trip_share_links SET revoked_at = now() WHERE trip_id = ${tripId}::uuid AND revoked_at IS NULL`;
    const token = randomBytes(32).toString('base64url');
    const rows = await tx.$queryRaw<{ created_at: string }[]>`
      INSERT INTO trip_share_links (trip_id, token_hash) VALUES (${tripId}::uuid, ${hashShareToken(token)})
      RETURNING ${iso(Prisma.sql`created_at`)} AS created_at`;
    return { token, createdAt: rows[0]!.created_at };
  });
}

/** Turns the active link off (owner only). Idempotent: without an active link nothing changes. */
export function revokeShareLink(userId: string, tripId: string): Promise<void> {
  return prisma.$transaction(async (tx) => {
    await requireTripRole(tx, userId, tripId, 'OWNER', true);
    await tx.$executeRaw`
      UPDATE trip_share_links SET revoked_at = now() WHERE trip_id = ${tripId}::uuid AND revoked_at IS NULL`;
  });
}

/** The trip of an active link; 404 for a malformed, unknown or turned-off token. */
async function tripIdOfToken(token: string): Promise<string> {
  if (!SHARE_TOKEN_PATTERN.test(token)) throw linkNotFound();
  const rows = await prisma.$queryRaw<{ trip_id: string }[]>`
    SELECT trip_id FROM trip_share_links WHERE token_hash = ${hashShareToken(token)} AND revoked_at IS NULL`;
  const tripId = rows[0]?.trip_id;
  if (tripId === undefined) throw linkNotFound();
  return tripId;
}

export async function getSharedTrip(token: string): Promise<SharedTrip> {
  const tripId = await tripIdOfToken(token);
  return prisma.$transaction((tx) => readTripSnapshot(tx, tripId), {
    isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
  });
}

export async function getSharedPhoto(token: string, photoId: string): Promise<PhotoFile> {
  const tripId = await tripIdOfToken(token);
  return getTripPhoto(prisma, tripId, photoId);
}

/** For the PDF of a shared trip: the snapshot plus a way to read its photos. */
export async function sharedTripForPdf(token: string): Promise<{ tripId: string; trip: SharedTrip }> {
  const tripId = await tripIdOfToken(token);
  return { tripId, trip: await getSharedTrip(token) };
}
