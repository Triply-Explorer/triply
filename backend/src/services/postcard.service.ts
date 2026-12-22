/**
 * "Postcard to Past Me" (My World): one postcard per user and stamped country, a short note
 * and an optional photo. Always scoped to the signed-in user; no one else can read them.
 *
 * A postcard can be written only for a country in the user's passport (stamped by hand or by
 * a finished trip). Removing the stamp keeps the postcard: it is not listed while the country
 * is unstamped and comes back if the country is stamped again.
 */
import { prisma } from '../config/database.js';
import { Prisma } from '../generated/prisma/client.js';
import type { Postcard } from '../types/postcard.js';
import { AppError } from '../utils/AppError.js';
import { getPassport } from './passport.service.js';
import type { PhotoContentType, PhotoFile } from './photo.service.js';

interface PostcardRow {
  country_code: string;
  note: string;
  has_photo: boolean;
  updated_at: string;
}

const UPDATED_AT = Prisma.raw(`to_char(updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`);
const countryNotFound = () => new AppError('Country not found', 404, 'COUNTRY_NOT_FOUND');
const postcardNotFound = () => new AppError('Postcard not found', 404, 'RESOURCE_NOT_FOUND');

function toPostcard(row: PostcardRow): Postcard {
  return { countryCode: row.country_code, note: row.note, hasPhoto: row.has_photo, updatedAt: row.updated_at };
}

/** The codes of the countries in the user's passport (both kinds of stamp, as GET /passport). */
async function stampedCodes(userId: string): Promise<Set<string>> {
  const { stamps } = await getPassport(userId);
  return new Set(stamps.map((stamp) => stamp.countryCode));
}

async function requireStamped(userId: string, countryCode: string): Promise<void> {
  const exists = await prisma.$queryRaw<{ code: string }[]>`SELECT code FROM countries WHERE code = ${countryCode}`;
  if (exists.length === 0) throw countryNotFound();
  if (!(await stampedCodes(userId)).has(countryCode)) {
    throw new AppError('Stamp the country before writing it a postcard', 409, 'CONFLICT');
  }
}

/** The user's postcards for stamped countries, by country code. */
export async function listPostcards(userId: string): Promise<Postcard[]> {
  const [rows, stamped] = await Promise.all([
    prisma.$queryRaw<PostcardRow[]>`SELECT country_code, note, photo_data IS NOT NULL AS has_photo, ${UPDATED_AT} AS updated_at
       FROM country_postcards WHERE user_id = ${userId}::uuid ORDER BY country_code`,
    stampedCodes(userId),
  ]);
  return rows.filter((row) => stamped.has(row.country_code)).map(toPostcard);
}

/** Writes or rewrites the note (idempotent); `created` is false when it was rewritten. */
export async function savePostcard(
  userId: string,
  countryCode: string,
  note: string,
): Promise<{ postcard: Postcard; created: boolean }> {
  await requireStamped(userId, countryCode);
  const rows = await prisma.$queryRaw<(PostcardRow & { inserted: boolean })[]>`INSERT INTO country_postcards (user_id, country_code, note)
     VALUES (${userId}::uuid, ${countryCode}, ${note})
     ON CONFLICT (user_id, country_code) DO UPDATE SET note = EXCLUDED.note, updated_at = now()
     RETURNING country_code, note, photo_data IS NOT NULL AS has_photo, ${UPDATED_AT} AS updated_at,
               (xmax = 0) AS inserted`;
  const row = rows[0]!;
  return { postcard: toPostcard(row), created: row.inserted };
}

/** Attaches (or replaces) the photo of an existing postcard. */
export async function savePostcardPhoto(userId: string, countryCode: string, file: PhotoFile): Promise<Postcard> {
  await requireStamped(userId, countryCode);
  const rows = await prisma.$queryRaw<PostcardRow[]>`UPDATE country_postcards
     SET photo_content_type = ${file.contentType}, photo_byte_size = ${file.data.length}::int, photo_data = ${file.data}, updated_at = now()
     WHERE user_id = ${userId}::uuid AND country_code = ${countryCode}
     RETURNING country_code, note, TRUE AS has_photo, ${UPDATED_AT} AS updated_at`;
  if (rows.length === 0) throw postcardNotFound();
  return toPostcard(rows[0]!);
}

/** Takes the photo off a postcard (idempotent); the note stays. */
export async function removePostcardPhoto(userId: string, countryCode: string): Promise<Postcard> {
  const rows = await prisma.$queryRaw<PostcardRow[]>`UPDATE country_postcards
     SET photo_content_type = NULL, photo_byte_size = NULL, photo_data = NULL,
         updated_at = CASE WHEN photo_data IS NULL THEN updated_at ELSE now() END
     WHERE user_id = ${userId}::uuid AND country_code = ${countryCode}
     RETURNING country_code, note, FALSE AS has_photo, ${UPDATED_AT} AS updated_at`;
  if (rows.length === 0) throw postcardNotFound();
  return toPostcard(rows[0]!);
}

/** The photo of one of the user's postcards (only while the country is stamped). */
export async function getPostcardPhoto(userId: string, countryCode: string): Promise<PhotoFile> {
  const rows = await prisma.$queryRaw<{ content_type: PhotoContentType; data: Uint8Array }[]>`
    SELECT photo_content_type AS content_type, photo_data AS data FROM country_postcards
    WHERE user_id = ${userId}::uuid AND country_code = ${countryCode} AND photo_data IS NOT NULL`;
  const row = rows[0];
  if (row === undefined || !(await stampedCodes(userId)).has(countryCode)) {
    throw new AppError('Photo not found', 404, 'RESOURCE_NOT_FOUND');
  }
  return { contentType: row.content_type, data: Buffer.from(row.data) };
}
