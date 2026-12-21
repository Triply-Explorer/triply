import { z } from 'zod';
import {
  DEFAULT_PLACE_CATEGORIES,
  SUPPORTED_PLACE_CATEGORIES,
  type SupportedPlaceCategory,
} from '../integrations/geoapify/geoapify.client.js';
import type { Continent } from '../generated/prisma/enums.js';
import { CONTINENT_QUERY_VALUES } from '../utils/continent.js';

const single = (message: string) => z.string({ error: message });

const intInRange = (min: number, max: number) => {
  const message = `Must be an integer between ${min} and ${max}`;
  return single(message)
    .regex(/^\d{1,6}$/, message)
    .transform(Number)
    .refine((value) => value >= min && value <= max, message);
};

/** Comma-separated list, trimmed, upper/lower-cased by the caller, duplicates removed. */
const list = (message: string) =>
  single(message).transform((value) => [...new Set(value.split(',').map((item) => item.trim()).filter((item) => item !== ''))]);

export const MAX_PLACES = 50;
export const DEFAULT_PLACES = 20;
export const DEFAULT_PLACES_RADIUS = 5_000;

const categoryMessage = `Must be one or more of: ${SUPPORTED_PLACE_CATEGORIES.join(', ')}`;
export const placesQuerySchema = z.object({
  category: list(categoryMessage)
    .transform((items) => items.map((item) => item.toLowerCase()))
    .refine((items) => items.length > 0 && items.every((item) => (SUPPORTED_PLACE_CATEGORIES as string[]).includes(item)), categoryMessage)
    .transform((items) => [...items].sort() as SupportedPlaceCategory[])
    .optional()
    .transform((items) => items ?? [...DEFAULT_PLACE_CATEGORIES].sort()),
  limit: intInRange(1, MAX_PLACES).default(DEFAULT_PLACES),
  radius: intInRange(500, 20_000).default(DEFAULT_PLACES_RADIUS),
  /** "area": also search the destination's whole city / province for sights (see places.service). */
  expand: single('Must be "area"')
    .refine((value) => value === 'area', 'Must be "area"')
    .optional(),
});

const continentValues = Object.keys(CONTINENT_QUERY_VALUES);
export const randomDestinationQuerySchema = z.object({
  country: single('Must be a two-letter ISO country code')
    .regex(/^[A-Za-z]{2}$/, 'Must be a two-letter ISO country code')
    .transform((value) => value.toUpperCase())
    .optional(),
  continent: single('Must be a continent')
    .refine((value) => Object.hasOwn(CONTINENT_QUERY_VALUES, value), `Must be one of: ${continentValues.join(', ')}`)
    .transform((value): Continent => CONTINENT_QUERY_VALUES[value]!)
    .optional(),
  featured: single('Must be true or false')
    .refine((value) => value === 'true' || value === 'false', 'Must be true or false')
    .transform((value) => value === 'true')
    .optional(),
});

export const DEFAULT_RATE_TARGETS = ['TRY', 'EUR', 'USD'] as const;
export const MAX_RATE_TARGETS = 30;
const currencyMessage = 'Must be a three-letter ISO 4217 currency code';
const currencyCode = /^[A-Z]{3}$/;

export const ratesQuerySchema = z
  .object({
    base: single(currencyMessage)
      .transform((value) => value.trim().toUpperCase())
      .refine((value) => currencyCode.test(value), currencyMessage)
      .default('EUR'),
    targets: list('Must be comma-separated currency codes')
      .transform((items) => items.map((item) => item.toUpperCase()))
      .refine((items) => items.length > 0 && items.every((item) => currencyCode.test(item)), 'Must be comma-separated three-letter ISO 4217 currency codes')
      .refine((items) => items.length <= MAX_RATE_TARGETS, `At most ${MAX_RATE_TARGETS} currencies`)
      .optional(),
  })
  .transform(({ base, targets }) => ({
    base,
    targets: (targets ?? [...DEFAULT_RATE_TARGETS]).filter((code) => code !== base).sort(),
  }))
  .refine(({ targets }) => targets.length > 0, { error: 'At least one target different from base', path: ['targets'] });
