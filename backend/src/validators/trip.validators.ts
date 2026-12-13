/**
 * Validation for the trip endpoints (api-contract §7.3). Bodies are strict objects: unknown
 * fields (including `id` and `userId`) → 400 VALIDATION_ERROR. Messages are fixed strings;
 * user input is never echoed back.
 */
import { z } from 'zod';
import { isDestinationSlug } from './catalog.validators.js';

export const MAX_TRIP_NAME_LENGTH = 120;
export const MAX_TRIP_CITIES = 50;
export const MAX_COVER_URL_LENGTH = 2048;
const MIN_YEAR = 1900;
const MAX_YEAR = 2999;

const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** True for a real calendar date written as YYYY-MM-DD (2027-02-30 is not one). */
export function isCalendarDate(value: string): boolean {
  const match = DATE_PATTERN.exec(value);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  if (year < MIN_YEAR || year > MAX_YEAR) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

const nameSchema = z
  .string({ error: `Must be 1-${MAX_TRIP_NAME_LENGTH} characters` })
  .trim()
  .min(1, 'Must not be blank')
  .max(MAX_TRIP_NAME_LENGTH, `Must be at most ${MAX_TRIP_NAME_LENGTH} characters`)
  .refine((value) => !CONTROL_CHARACTERS.test(value), 'Must not contain control characters');

const dateSchema = z
  .string({ error: 'Must be a date in YYYY-MM-DD format' })
  .refine(isCalendarDate, 'Must be a real date in YYYY-MM-DD format');

/** An https URL, or null. An empty string clears the cover. The URL is stored, never fetched. */
const coverImageUrlSchema = z
  .string({ error: 'Must be an https URL or null' })
  .trim()
  .max(MAX_COVER_URL_LENGTH, `Must be at most ${MAX_COVER_URL_LENGTH} characters`)
  .transform((value) => (value === '' ? null : value))
  .pipe(z.url({ protocol: /^https$/, error: 'Must be an https URL or null' }).nullable())
  .nullable();

/** A Destination id (city slug). A badly formed id is a validation error, not a missing city. */
export const cityIdSchema = z
  .string({ error: 'Must be a destination id' })
  .refine(isDestinationSlug, 'Must be a destination id');

const endNotBeforeStart = <T extends { startDate: string; endDate: string }>(body: T) => body.endDate >= body.startDate;
const DATE_RANGE_ERROR = { path: ['endDate'], error: 'Must be on or after startDate' };

export const createTripBodySchema = z
  .strictObject({
    name: nameSchema,
    startDate: dateSchema,
    endDate: dateSchema,
    coverImageUrl: coverImageUrlSchema.optional().transform((value) => value ?? null),
    cityIds: z
      .array(cityIdSchema, { error: 'Must be a list of destination ids' })
      .max(MAX_TRIP_CITIES, `At most ${MAX_TRIP_CITIES} destinations`)
      .refine((ids) => new Set(ids).size === ids.length, 'Must not contain the same destination twice')
      .optional()
      .transform((ids) => ids ?? []),
  })
  .refine(endNotBeforeStart, DATE_RANGE_ERROR);
export type CreateTripBody = z.output<typeof createTripBodySchema>;

/** PUT /trips/:tripId: any of the editable fields; the others keep their values. */
export const updateTripBodySchema = z
  .strictObject({
    name: nameSchema.optional(),
    startDate: dateSchema.optional(),
    endDate: dateSchema.optional(),
    coverImageUrl: coverImageUrlSchema.optional(),
  })
  .refine((body) => Object.values(body).some((value) => value !== undefined), 'At least one field is required')
  .refine(
    (body) => body.startDate === undefined || body.endDate === undefined || body.endDate >= body.startDate,
    DATE_RANGE_ERROR,
  );
export type UpdateTripBody = z.output<typeof updateTripBodySchema>;

export const addDestinationBodySchema = z.strictObject({ cityId: cityIdSchema });

const uuidParam = (message: string) => z.string({ error: message }).refine(isUuid, message);

export const tripParamsSchema = z.object({ tripId: uuidParam('Must be a trip id (UUID)') });
export const tripDestinationParamsSchema = z.object({
  tripId: uuidParam('Must be a trip id (UUID)'),
  destinationId: uuidParam('Must be a trip destination id (UUID)'),
});
