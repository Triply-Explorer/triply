/**
 * Query validation for the destination catalog (api-contract §4–§5).
 * Unknown query parameters are ignored; invalid values of known ones → 400 VALIDATION_ERROR.
 * Every message is a fixed string: user input is never echoed back.
 */
import { z } from 'zod';
import type { Continent } from '../generated/prisma/enums.js';
import { CONTINENT_QUERY_VALUES } from '../utils/continent.js';
import { normalizeSearchText } from '../utils/searchNormalization.js';
import { MAX_SLUG_LENGTH, SLUG_PATTERN } from '../utils/slug.js';

export const MAX_SEARCH_LENGTH = 100;
export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;
const MAX_PAGE = 100_000;

/** A single query-string value (repeated parameters such as `?q=a&q=b` arrive as arrays and are rejected). */
const single = (message: string) => z.string({ error: message });

const positiveInt = (min: number, max: number, message: string) =>
  single(message)
    .regex(/^\d{1,9}$/, message)
    .transform(Number)
    .refine((value) => value >= min && value <= max, message);

/** Search text: max 100 characters, normalized like the stored search_name. Empty → no filter. */
const searchQuery = single('Must be a single search text')
  .refine((value) => value.trim().length <= MAX_SEARCH_LENGTH, `Must be at most ${MAX_SEARCH_LENGTH} characters`)
  .transform((value) => normalizeSearchText(value) || undefined);

const countryCode = single('Must be a two-letter ISO country code')
  .regex(/^[A-Za-z]{2}$/, 'Must be a two-letter ISO country code')
  .transform((value) => value.toUpperCase());

const continentValues = Object.keys(CONTINENT_QUERY_VALUES);
const continent = single('Must be a continent')
  .refine((value) => Object.hasOwn(CONTINENT_QUERY_VALUES, value), `Must be one of: ${continentValues.join(', ')}`)
  .transform((value): Continent => CONTINENT_QUERY_VALUES[value]!);

const booleanFlag = single('Must be true or false')
  .refine((value) => value === 'true' || value === 'false', 'Must be true or false')
  .transform((value) => value === 'true');

export const DESTINATION_SORTS = ['name', '-name', 'country', '-population', 'population'] as const;
export type DestinationSort = (typeof DESTINATION_SORTS)[number];

export const destinationListQuerySchema = z.object({
  q: searchQuery.optional(),
  country: countryCode.optional(),
  continent: continent.optional(),
  sort: z.enum(DESTINATION_SORTS, { error: `Must be one of: ${DESTINATION_SORTS.join(', ')}` }).optional(),
  page: positiveInt(1, MAX_PAGE, `Must be an integer between 1 and ${MAX_PAGE}`).default(1),
  limit: positiveInt(1, MAX_PAGE_SIZE, `Must be an integer between 1 and ${MAX_PAGE_SIZE}`).default(DEFAULT_PAGE_SIZE),
  featured: booleanFlag.optional(),
});
export type DestinationListQuery = z.output<typeof destinationListQuerySchema>;

/** `page` and `limit` alone, with the catalog defaults (e.g. GET /favorites). */
export const pageQuerySchema = destinationListQuerySchema.pick({ page: true, limit: true });
export type PageQuery = z.output<typeof pageQuerySchema>;

export const COUNTRY_SORTS = ['name', '-destinationCount'] as const;
export type CountrySort = (typeof COUNTRY_SORTS)[number];

export const countryListQuerySchema = z.object({
  q: searchQuery.optional(),
  hasDestinations: booleanFlag.optional(),
  sort: z.enum(COUNTRY_SORTS, { error: `Must be one of: ${COUNTRY_SORTS.join(', ')}` }).default('name'),
  continent: continent.optional(),
});
export type CountryListQuery = z.output<typeof countryListQuerySchema>;

/** Path slug. Anything that is not a valid slug cannot exist, so the caller answers 404. */
export function isDestinationSlug(value: string): boolean {
  return value.length <= MAX_SLUG_LENGTH && SLUG_PATTERN.test(value);
}

/** GET /countries/:code */
export const countryCodeParamsSchema = z.object({
  code: z
    .string()
    .regex(/^[A-Za-z]{2}$/, 'Must be a two-letter ISO country code')
    .transform((value) => value.toUpperCase()),
});
