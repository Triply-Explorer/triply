/**
 * Stop photos (api-contract §7.7), stored in trip_stop_photos.data. The upload is the raw image
 * (Content-Type image/jpeg, image/png or image/webp, at most 3 MB). The type is decided by the
 * file signature, never by the header alone, and only those three types are ever served, so an
 * upload cannot turn into HTML or script in a browser.
 */
import { prisma } from '../config/database.js';
import type { StopPhoto } from '../types/trip.js';
import { AppError } from '../utils/AppError.js';
import { type Db, requireTripRole, touchTrip } from './tripAccess.js';

export const MAX_PHOTO_BYTES = 3 * 1024 * 1024;
export const MAX_PHOTOS_PER_STOP = 6;
export const PHOTO_CONTENT_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type PhotoContentType = (typeof PHOTO_CONTENT_TYPES)[number];

export interface PhotoFile {
  contentType: PhotoContentType;
  data: Buffer;
}

const photoNotFound = () => new AppError('Photo not found', 404, 'RESOURCE_NOT_FOUND');

/** The image type from the first bytes of the file, or undefined for anything else. */
export function sniffImageType(data: Buffer): PhotoContentType | undefined {
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'image/jpeg';
  if (data.length >= 8 && data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return 'image/png';
  }
  if (data.length >= 12 && data.toString('latin1', 0, 4) === 'RIFF' && data.toString('latin1', 8, 12) === 'WEBP') {
    return 'image/webp';
  }
  return undefined;
}

/** Validates an upload body (from express.raw) and returns its real type. */
export function readUpload(body: unknown): PhotoFile {
  if (!Buffer.isBuffer(body) || body.length === 0) {
    throw new AppError('Send the image as the request body (image/jpeg, image/png or image/webp)', 415, 'UNSUPPORTED_MEDIA_TYPE');
  }
  if (body.length > MAX_PHOTO_BYTES) throw new AppError('The image must be at most 3 MB', 413, 'PAYLOAD_TOO_LARGE');
  const contentType = sniffImageType(body);
  if (contentType === undefined) {
    throw new AppError('Only JPEG, PNG and WebP images are accepted', 415, 'UNSUPPORTED_MEDIA_TYPE');
  }
  return { contentType, data: body };
}

/** Adds a photo to a stop (owner or editor); 409 when the stop already has the maximum. */
export function addStopPhoto(userId: string, tripId: string, stopId: string, file: PhotoFile): Promise<StopPhoto> {
  return prisma.$transaction(async (tx) => {
    await requireTripRole(tx, userId, tripId, 'EDITOR', true);
    const stops = await tx.$queryRaw<{ photos: number }[]>`
      SELECT (SELECT count(*)::int FROM trip_stop_photos p WHERE p.stop_id = s.id) AS photos
      FROM trip_stops s WHERE s.id = ${stopId}::uuid AND s.trip_id = ${tripId}::uuid`;
    if (stops.length === 0) throw new AppError('Stop not found', 404, 'RESOURCE_NOT_FOUND');
    if (stops[0]!.photos >= MAX_PHOTOS_PER_STOP) {
      throw new AppError(`A stop can have at most ${MAX_PHOTOS_PER_STOP} photos`, 409, 'CONFLICT');
    }
    const rows = await tx.$queryRaw<{ id: string; created_at: string }[]>`
      INSERT INTO trip_stop_photos (stop_id, trip_id, uploaded_by, content_type, byte_size, data)
      VALUES (${stopId}::uuid, ${tripId}::uuid, ${userId}::uuid, ${file.contentType}, ${file.data.length}::int, ${file.data})
      RETURNING id, to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created_at`;
    await touchTrip(tx, tripId);
    return { id: rows[0]!.id, contentType: file.contentType, byteSize: file.data.length, createdAt: rows[0]!.created_at };
  });
}

async function readPhoto(db: Db, tripId: string, photoId: string, stopId?: string): Promise<PhotoFile> {
  const rows = await db.$queryRaw<{ content_type: PhotoContentType; data: Uint8Array }[]>`
    SELECT content_type, data FROM trip_stop_photos
    WHERE id = ${photoId}::uuid AND trip_id = ${tripId}::uuid
      AND (${stopId ?? null}::uuid IS NULL OR stop_id = ${stopId ?? null}::uuid)`;
  const row = rows[0];
  if (row === undefined) throw photoNotFound();
  return { contentType: row.content_type, data: Buffer.from(row.data) };
}

/** The image of a photo of a trip the user can see. */
export async function getStopPhoto(userId: string, tripId: string, stopId: string, photoId: string): Promise<PhotoFile> {
  await requireTripRole(prisma, userId, tripId, 'VIEWER');
  return readPhoto(prisma, tripId, photoId, stopId);
}

/** A photo of a trip, without access check: for the public share link (share.service). */
export function getTripPhoto(db: Db, tripId: string, photoId: string): Promise<PhotoFile> {
  return readPhoto(db, tripId, photoId);
}

export function deleteStopPhoto(userId: string, tripId: string, stopId: string, photoId: string): Promise<void> {
  return prisma.$transaction(async (tx) => {
    await requireTripRole(tx, userId, tripId, 'EDITOR', true);
    const deleted = await tx.$executeRaw`
      DELETE FROM trip_stop_photos
      WHERE id = ${photoId}::uuid AND stop_id = ${stopId}::uuid AND trip_id = ${tripId}::uuid`;
    if (deleted === 0) throw photoNotFound();
    await touchTrip(tx, tripId);
  });
}
