import { z } from 'zod';
import { isCalendarDate } from './trip.validators.js';

/** Path code: two letters, upper-cased. Anything else cannot exist, so the caller answers 404. */
export function normalizeCountryCode(value: string): string | null {
  return /^[A-Za-z]{2}$/.test(value) ? value.toUpperCase() : null;
}

/** Today's date (YYYY-MM-DD) in the time zone that is furthest ahead (UTC+14). */
function latestTodayOnEarth(now = new Date()): string {
  return new Date(now.getTime() + 14 * 3_600_000).toISOString().slice(0, 10);
}

/**
 * PUT /users/me/passport/:countryCode body. Optional: an empty body (or none) stamps the
 * country without a date. `firstVisitedOn` must be a real date that is not in the future
 * anywhere on Earth; null clears the date.
 */
export const stampBodySchema = z
  .strictObject({
    firstVisitedOn: z
      .string({ error: 'Must be a date in YYYY-MM-DD format or null' })
      .refine(isCalendarDate, 'Must be a real date in YYYY-MM-DD format')
      .refine((value) => value <= latestTodayOnEarth(), 'Must not be in the future')
      .nullable()
      .optional(),
  })
  .optional()
  .transform((body) => body ?? {});
export type StampBody = z.output<typeof stampBodySchema>;
