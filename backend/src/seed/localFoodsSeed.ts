/**
 * Curated local foods (prisma/seed-data/local-foods.json → local_foods).
 *
 * Idempotent: rows are matched by (country_code, name); new dishes are inserted, changed
 * ones updated, and rows that are not in the file are never touched or deleted. A city
 * speciality names its city by slug; the city must exist and lie in the dish's country.
 * Run it after the catalog seed (scripts/seed-catalog.ts does both).
 */
import { readFileSync } from 'node:fs';
import type { ClientBase } from 'pg';
import { z } from 'zod';
import { isDestinationSlug } from '../validators/catalog.validators.js';

const httpsUrl = z.string().max(2048).regex(/^https:\/\/\S+$/, 'Must be an https URL');
const text = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((value) => !/[\u0000-\u001f\u007f]/.test(value), 'Must not contain control characters');

export const localFoodSeedSchema = z.strictObject({
  countryCode: z.string().regex(/^[A-Z]{2}$/),
  city: z.string().refine(isDestinationSlug, 'Must be a destination slug').nullable(),
  name: text(100),
  description: text(600),
  sourceUrl: httpsUrl.nullable(),
});
export type LocalFoodSeed = z.infer<typeof localFoodSeedSchema>;

const localFoodFileSchema = z.strictObject({
  generatedBy: z.string(),
  records: z.array(localFoodSeedSchema),
});

export class LocalFoodSeedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SeedLocalFoodError';
  }
}

/** Reads and validates the file: schema, and no dish twice in one country. */
export function loadLocalFoodsSeed(path: string): LocalFoodSeed[] {
  const parsed = localFoodFileSchema.safeParse(JSON.parse(readFileSync(path, 'utf8')));
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new LocalFoodSeedError(`Invalid local food seed at ${issue?.path.join('.')}: ${issue?.message}`);
  }
  const seen = new Set<string>();
  for (const food of parsed.data.records) {
    const key = `${food.countryCode}/${food.name.toLowerCase()}`;
    if (seen.has(key)) throw new LocalFoodSeedError(`Duplicate local food: ${food.countryCode} ${food.name}`);
    seen.add(key);
  }
  return parsed.data.records;
}

export interface LocalFoodSeedResult {
  inserted: number;
  updated: number;
  unchanged: number;
}

/**
 * Upserts the dishes in ONE transaction (its own, or the caller's if one is open). Any error
 * (unknown country or city, city in another country) rolls everything back.
 */
export async function applyLocalFoodsSeed(client: ClientBase, foods: LocalFoodSeed[]): Promise<LocalFoodSeedResult> {
  const result: LocalFoodSeedResult = { inserted: 0, updated: 0, unchanged: 0 };
  await client.query('BEGIN');
  try {
    const slugs = [...new Set(foods.flatMap((food) => (food.city === null ? [] : [food.city])))];
    const cityRows = await client.query<{ slug: string; id: string; country_code: string }>(
      'SELECT slug, id, country_code FROM cities WHERE slug = ANY($1::text[])',
      [slugs],
    );
    const cities = new Map(cityRows.rows.map((row) => [row.slug, row]));
    const countryRows = await client.query<{ code: string }>('SELECT code FROM countries WHERE code = ANY($1::text[])', [
      [...new Set(foods.map((food) => food.countryCode))],
    ]);
    const countries = new Set(countryRows.rows.map((row) => row.code));

    for (const food of foods) {
      if (!countries.has(food.countryCode)) throw new LocalFoodSeedError(`Unknown country ${food.countryCode} for ${food.name}`);
      let cityId: string | null = null;
      if (food.city !== null) {
        const city = cities.get(food.city);
        if (city === undefined) throw new LocalFoodSeedError(`Unknown city ${food.city} for ${food.name}`);
        if (city.country_code !== food.countryCode) {
          throw new LocalFoodSeedError(`City ${food.city} is not in ${food.countryCode} (${food.name})`);
        }
        cityId = city.id;
      }
      const { rows } = await client.query<{ inserted: boolean }>(
        `INSERT INTO local_foods (country_code, city_id, name, description, source_url)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (country_code, name) DO UPDATE
           SET city_id = EXCLUDED.city_id, description = EXCLUDED.description,
               source_url = EXCLUDED.source_url, updated_at = now()
           WHERE (local_foods.city_id, local_foods.description, local_foods.source_url)
                 IS DISTINCT FROM (EXCLUDED.city_id, EXCLUDED.description, EXCLUDED.source_url)
         RETURNING (xmax = 0) AS inserted`,
        [food.countryCode, cityId, food.name, food.description, food.sourceUrl],
      );
      const row = rows[0];
      if (row === undefined) result.unchanged++;
      else if (row.inserted) result.inserted++;
      else result.updated++;
    }
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}
