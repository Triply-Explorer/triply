/**
 * Curated local foods (prisma/seed-data/local-foods.json → local_foods, local_food_places).
 *
 * Idempotent: rows are matched by (country_code, name); new dishes are inserted, changed
 * ones updated, and rows that are not in the file are never touched or deleted. A city
 * speciality names its city by slug; the city must exist and lie in the dish's country.
 *
 * `places` links one dish to several cities (local_food_places). `coversRegion: true` means the
 * dish belongs to the city's whole region: every city with the same country and admin_region
 * shows it (in Türkiye: the province), so that city must have an admin_region. `city` is kept
 * for the older records and is mirrored into local_food_places as a city-only link. Links are
 * added or updated, never deleted. `featuredRank` (optional, 1 = most famous) puts a dish first
 * in that city only (not in the other cities of its region); when absent the link keeps the rank
 * it has in the database. It needs the featured_rank migration.
 *
 * `imageUrl` / `imageAttribution` are optional and change the row only when present, so dishes
 * without them keep whatever the database has. Images must be Wikimedia Commons files.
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

const citySlug = z.string().refine(isDestinationSlug, 'Must be a destination slug');

const foodPlaceSchema = z.strictObject({
  city: citySlug,
  coversRegion: z.boolean(),
  featuredRank: z.number().int().min(1).max(99).optional(),
});

export const localFoodSeedSchema = z
  .strictObject({
    countryCode: z.string().regex(/^[A-Z]{2}$/),
    city: citySlug.nullable(),
    places: z.array(foodPlaceSchema).min(1).optional(),
    name: text(100),
    description: text(600),
    sourceUrl: httpsUrl.nullable(),
    imageUrl: httpsUrl.regex(/^https:\/\/upload\.wikimedia\.org\//, 'Must be a Wikimedia Commons file').nullable().optional(),
    imageAttribution: text(300).nullable().optional(),
  })
  .refine((food) => (food.imageUrl ?? null) === null || (food.imageAttribution ?? null) !== null, {
    message: 'An image needs its attribution',
    path: ['imageAttribution'],
  })
  .refine((food) => new Set(food.places?.map((place) => place.city)).size === (food.places?.length ?? 0), {
    message: 'A city is listed twice',
    path: ['places'],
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
  /** local_food_places rows. */
  links: { inserted: number; updated: number; unchanged: number };
}

/**
 * Upserts the dishes in ONE transaction (its own, or the caller's if one is open). Any error
 * (unknown country or city, city in another country) rolls everything back.
 */
export async function applyLocalFoodsSeed(client: ClientBase, foods: LocalFoodSeed[]): Promise<LocalFoodSeedResult> {
  const result: LocalFoodSeedResult = { inserted: 0, updated: 0, unchanged: 0, links: { inserted: 0, updated: 0, unchanged: 0 } };
  await client.query('BEGIN');
  try {
    const slugs = [
      ...new Set(foods.flatMap((food) => [...(food.city === null ? [] : [food.city]), ...(food.places ?? []).map((place) => place.city)])),
    ];
    const cityRows = await client.query<{ slug: string; id: string; country_code: string; admin_region: string | null }>(
      'SELECT slug, id, country_code, admin_region FROM cities WHERE slug = ANY($1::text[])',
      [slugs],
    );
    const cities = new Map(cityRows.rows.map((row) => [row.slug, row]));
    const countryRows = await client.query<{ code: string }>('SELECT code FROM countries WHERE code = ANY($1::text[])', [
      [...new Set(foods.map((food) => food.countryCode))],
    ]);
    const countries = new Set(countryRows.rows.map((row) => row.code));

    const cityIn = (slug: string, food: LocalFoodSeed) => {
      const city = cities.get(slug);
      if (city === undefined) throw new LocalFoodSeedError(`Unknown city ${slug} for ${food.name}`);
      if (city.country_code !== food.countryCode) {
        throw new LocalFoodSeedError(`City ${slug} is not in ${food.countryCode} (${food.name})`);
      }
      return city;
    };

    for (const food of foods) {
      if (!countries.has(food.countryCode)) throw new LocalFoodSeedError(`Unknown country ${food.countryCode} for ${food.name}`);
      const cityId = food.city === null ? null : cityIn(food.city, food).id;
      const links = new Map<string, { coversRegion: boolean; featuredRank: number | undefined }>();
      if (cityId !== null) links.set(cityId, { coversRegion: false, featuredRank: undefined });
      for (const place of food.places ?? []) {
        const city = cityIn(place.city, food);
        if (place.coversRegion && city.admin_region === null) {
          throw new LocalFoodSeedError(`City ${place.city} has no region, so it cannot carry a regional dish (${food.name})`);
        }
        const known = links.get(city.id);
        links.set(city.id, {
          coversRegion: (known?.coversRegion ?? false) || place.coversRegion,
          featuredRank: place.featuredRank ?? known?.featuredRank,
        });
      }

      // The image columns change only when the record names them ($6 = true).
      const hasImage = food.imageUrl !== undefined;
      const { rows } = await client.query<{ id: string; inserted: boolean }>(
        `INSERT INTO local_foods (country_code, city_id, name, description, source_url, image_url, image_attribution)
         VALUES ($1, $2, $3, $4, $5, $7, $8)
         ON CONFLICT (country_code, name) DO UPDATE
           SET city_id = EXCLUDED.city_id, description = EXCLUDED.description,
               source_url = EXCLUDED.source_url,
               image_url = CASE WHEN $6 THEN EXCLUDED.image_url ELSE local_foods.image_url END,
               image_attribution = CASE WHEN $6 THEN EXCLUDED.image_attribution ELSE local_foods.image_attribution END,
               updated_at = now()
           WHERE (local_foods.city_id, local_foods.description, local_foods.source_url)
                 IS DISTINCT FROM (EXCLUDED.city_id, EXCLUDED.description, EXCLUDED.source_url)
              OR ($6 AND (local_foods.image_url, local_foods.image_attribution)
                         IS DISTINCT FROM (EXCLUDED.image_url, EXCLUDED.image_attribution))
         RETURNING id, (xmax = 0) AS inserted`,
        [food.countryCode, cityId, food.name, food.description, food.sourceUrl, hasImage, food.imageUrl ?? null, food.imageAttribution ?? null],
      );
      const row = rows[0];
      if (row === undefined) result.unchanged++;
      else if (row.inserted) result.inserted++;
      else result.updated++;

      if (links.size === 0) continue;
      const foodId =
        row?.id ??
        (await client.query<{ id: string }>('SELECT id FROM local_foods WHERE country_code = $1 AND name = $2', [food.countryCode, food.name]))
          .rows[0]!.id;
      for (const [linkCityId, { coversRegion, featuredRank }] of links) {
        // Without a featuredRank the statement does not name the column, so links of dishes
        // without one are written exactly as before (also where the migration is not applied).
        const link =
          featuredRank === undefined
            ? await client.query<{ inserted: boolean }>(
                `INSERT INTO local_food_places (food_id, city_id, covers_region)
                 VALUES ($1, $2, $3)
                 ON CONFLICT (food_id, city_id) DO UPDATE SET covers_region = EXCLUDED.covers_region
                   WHERE local_food_places.covers_region IS DISTINCT FROM EXCLUDED.covers_region
                 RETURNING (xmax = 0) AS inserted`,
                [foodId, linkCityId, coversRegion],
              )
            : await client.query<{ inserted: boolean }>(
                `INSERT INTO local_food_places (food_id, city_id, covers_region, featured_rank)
                 VALUES ($1, $2, $3, $4)
                 ON CONFLICT (food_id, city_id) DO UPDATE
                   SET covers_region = EXCLUDED.covers_region, featured_rank = EXCLUDED.featured_rank
                   WHERE (local_food_places.covers_region, local_food_places.featured_rank)
                         IS DISTINCT FROM (EXCLUDED.covers_region, EXCLUDED.featured_rank)
                 RETURNING (xmax = 0) AS inserted`,
                [foodId, linkCityId, coversRegion, featuredRank],
              );
        const linked = link.rows[0];
        if (linked === undefined) result.links.unchanged++;
        else if (linked.inserted) result.links.inserted++;
        else result.links.updated++;
      }
    }
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}
