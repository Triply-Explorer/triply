import { assertString, foldLatinLetters, foldTurkishI } from './textFolding.js';

/**
 * Slug generation for public city identifiers (`cities.slug`, exposed as `Destination.id`).
 *
 * Deliberately separate from search normalization: a slug is lowercase ASCII only and is
 * IMMUTABLE once published, whereas search text keeps non-Latin scripts and may be
 * recomputed at any time.
 */

/** Must match the CHECK constraint `cities_slug_format` in the initial migration. */
export const MAX_SLUG_LENGTH = 100;
export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Length limits that keep every candidate (with suffixes) below MAX_SLUG_LENGTH. */
const MAX_BASE_LENGTH = 50;
const MAX_ADMIN_REGION_LENGTH = 40;

/** Destination IDs already used by the frontend. They are seeded first and never change. */
export const FRONTEND_DESTINATION_SLUGS = [
  'istanbul',
  'izmir',
  'paris',
  'rome',
  'london',
  'tokyo',
  'kyoto',
  'new-york',
  'rio-de-janeiro',
  'cape-town',
  'sydney',
  'cairo',
] as const;

const COMBINING_MARKS_PATTERN = /\p{M}/gu;
const APOSTROPHES_PATTERN = /['’‘ʼ`´]/g;
const NON_SLUG_CHARACTERS_PATTERN = /[^a-z0-9]+/g;
const EDGE_HYPHENS_PATTERN = /^-+|-+$/g;
const COUNTRY_CODE_PATTERN = /^[A-Z]{2}$/;

export class SlugGenerationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SlugGenerationError';
  }
}

export function isValidSlug(value: unknown): value is string {
  return typeof value === 'string' && value.length <= MAX_SLUG_LENGTH && SLUG_PATTERN.test(value);
}

/**
 * Converts text to a lowercase ASCII, hyphen-separated slug fragment.
 * Returns null when nothing usable remains (e.g. "東京", "!!!"): callers must then use an
 * explicit fallback; an empty slug is never produced.
 *
 *   "Rio de Janeiro" → "rio-de-janeiro", "İzmir" → "izmir", "Xi'an" → "xian",
 *   "Washington, D.C." → "washington-d-c", "Łódź" → "lodz".
 */
export function slugifyLatin(text: string, maxLength: number = MAX_BASE_LENGTH): string | null {
  assertString(text, 'slugifyLatin');

  const ascii = foldLatinLetters(
    foldTurkishI(text).normalize('NFKD').replace(COMBINING_MARKS_PATTERN, '').toLowerCase(),
  )
    .replace(APOSTROPHES_PATTERN, '')
    .replace(NON_SLUG_CHARACTERS_PATTERN, '-')
    .replace(EDGE_HYPHENS_PATTERN, '');

  const truncated = ascii.slice(0, maxLength).replace(EDGE_HYPHENS_PATTERN, '');
  return truncated === '' ? null : truncated;
}

export interface CitySlugInput {
  /** Display name, ideally the English/Latin name (GeoNames `name` or `asciiname`). */
  name: string;
  /** ISO 3166-1 alpha-2, upper case. */
  countryCode: string;
  adminRegion?: string | null;
  geonamesId?: number | null;
  /** Explicit slug chosen by the team (curated seed data). */
  curatedSlug?: string | null;
  /** Slug already stored for this city. If present it is returned unchanged. */
  existingSlug?: string | null;
}

export type SlugTakenCheck = (slug: string) => boolean;

/** Static path segments under /destinations (e.g. GET /destinations/random): never city slugs. */
export const RESERVED_DESTINATION_SLUGS: ReadonlySet<string> = new Set(['random']);

function assertCountryCode(countryCode: string): void {
  if (typeof countryCode !== 'string' || !COUNTRY_CODE_PATTERN.test(countryCode)) {
    throw new SlugGenerationError('countryCode must be an upper-case ISO 3166-1 alpha-2 code');
  }
}

function assertGeonamesId(geonamesId: number | null | undefined): void {
  if (geonamesId != null && (!Number.isSafeInteger(geonamesId) || geonamesId <= 0)) {
    throw new SlugGenerationError('geonamesId must be a positive integer');
  }
}

/**
 * Ordered, deterministic slug candidates for a new city:
 *
 *   1. name                       paris
 *   2. name-country               paris-us
 *   3. name-adminRegion-country   paris-texas-us    (only with an admin region that differs from the name)
 *   4. name-geonamesId            paris-<geonamesId> (only with a GeoNames ID)
 *
 * Without a usable Latin name: `city-<geonamesId>`, or no candidates at all.
 */
export function citySlugCandidates(input: CitySlugInput): string[] {
  assertString(input.name, 'citySlugCandidates');
  assertCountryCode(input.countryCode);
  assertGeonamesId(input.geonamesId);

  if (input.name.trim() === '') {
    throw new SlugGenerationError('City name must not be empty');
  }

  const country = input.countryCode.toLowerCase();
  const base = slugifyLatin(input.name, MAX_BASE_LENGTH);
  const admin = input.adminRegion ? slugifyLatin(input.adminRegion, MAX_ADMIN_REGION_LENGTH) : null;
  const id = input.geonamesId ?? null;

  const candidates: (string | null)[] = base
    ? [base, `${base}-${country}`, admin && admin !== base ? `${base}-${admin}-${country}` : null, id ? `${base}-${id}` : null]
    : [id ? `city-${id}` : null];

  return [...new Set(candidates.filter((candidate): candidate is string => candidate !== null))];
}

/**
 * Returns the slug for a city.
 *
 * - `existingSlug` set → returned unchanged (published slugs never change, even after a rename).
 * - `curatedSlug` set  → used as is; it must be valid and free.
 * - otherwise          → the first free candidate from `citySlugCandidates`.
 *
 * Throws SlugGenerationError instead of ever returning an empty or random slug.
 */
export function generateCitySlug(input: CitySlugInput, isTakenByCity: SlugTakenCheck): string {
  const isTaken: SlugTakenCheck = (slug) => RESERVED_DESTINATION_SLUGS.has(slug) || isTakenByCity(slug);
  if (input.existingSlug != null) {
    if (!isValidSlug(input.existingSlug)) {
      throw new SlugGenerationError('Stored slug is not a valid slug');
    }
    return input.existingSlug;
  }

  if (input.curatedSlug != null) {
    if (!isValidSlug(input.curatedSlug)) {
      throw new SlugGenerationError('Curated slug is not a valid slug');
    }
    if (isTaken(input.curatedSlug)) {
      throw new SlugGenerationError(`Curated slug "${input.curatedSlug}" is already in use`);
    }
    return input.curatedSlug;
  }

  const candidates = citySlugCandidates(input);
  if (candidates.length === 0) {
    throw new SlugGenerationError(
      'Name has no Latin characters and no GeoNames ID is available: provide a curated slug',
    );
  }

  const free = candidates.find((candidate) => !isTaken(candidate));
  if (free === undefined) {
    throw new SlugGenerationError(
      `All slug candidates are taken (${candidates.join(', ')}): provide a curated slug`,
    );
  }
  return free;
}

export interface SlugPriorityInput {
  name: string;
  population?: number | null;
  geonamesId?: number | null;
}

/**
 * Sort order for bulk imports, so that slug assignment is reproducible: larger population
 * first (the best-known city gets the short slug), then lower GeoNames ID, then name.
 */
export function compareSlugPriority(a: SlugPriorityInput, b: SlugPriorityInput): number {
  const populationA = a.population ?? -1;
  const populationB = b.population ?? -1;
  if (populationA !== populationB) return populationB - populationA;

  const idA = a.geonamesId ?? Number.MAX_SAFE_INTEGER;
  const idB = b.geonamesId ?? Number.MAX_SAFE_INTEGER;
  if (idA !== idB) return idA - idB;

  if (a.name === b.name) return 0;
  return a.name < b.name ? -1 : 1;
}
