import { Prisma } from '../generated/prisma/client.js';
import { prisma } from '../config/database.js';
import type { DestinationFood, FoodScope } from '../types/catalog.js';

interface FoodRow {
  id: string;
  name: string;
  description: string;
  source_url: string | null;
  image_url: string | null;
  image_attribution: string | null;
  scope: FoodScope;
  featured_rank?: number | null;
}

/**
 * GeoNames writes some first-level regions with a suffix ("İzmir Province"); the label shows the
 * bare name ("İzmir") and the client adds the word that fits the country.
 */
export function regionDisplayName(adminRegion: string): string {
  return adminRegion.replace(/\s+Province$/u, '').trim() || adminRegion;
}

/**
 * The curated dishes of a destination, most local first:
 * - "city": linked to this city only (local_foods.city_id, or a local_food_places row of the city
 *   without covers_region), e.g. Nazilli pidesi in Nazilli;
 * - "region": linked with covers_region to a city of the same country and the same non-null
 *   admin_region (in Türkiye: the province), that city itself included: a dish of Aydın province
 *   is "region" in Aydın and in Nazilli alike;
 * - "country": linked to no city at all, a dish of the whole country.
 * A dish linked only to other cities or regions is not shown.
 *
 * Order: dishes featured for this city first (local_food_places.featured_rank on the link to
 * this very city, 1 = the most famous; a rank on Aydın's link does not reorder Nazilli), then
 * city, region, country, each by name, as before.
 * Until the featured_rank migration is applied the column does not exist; the order is then the
 * old one and featuredRank is null (checked on the same query as the city, no extra round trip).
 * Returns null when the destination does not exist, and an empty list when no dish has been
 * curated for its country yet (database only, no external call).
 */
export async function listDestinationFoods(slug: string): Promise<DestinationFood[] | null> {
  const cities = await prisma.$queryRaw<{ id: string; country_code: string; admin_region: string | null; ranked?: boolean }[]>`
    SELECT id, country_code, admin_region,
      EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = 'local_food_places' AND column_name = 'featured_rank'
      ) AS ranked
    FROM cities WHERE slug = ${slug}`;
  const city = cities[0];
  if (city === undefined) return null;

  const rank =
    city.ranked === true
      ? Prisma.sql`, (
          SELECT p.featured_rank FROM local_food_places p WHERE p.food_id = f.id AND p.city_id = ${city.id}::uuid
        ) AS featured_rank`
      : Prisma.empty;
  const featuredFirst = city.ranked === true ? Prisma.sql`featured_rank ASC NULLS LAST, ` : Prisma.empty;

  const rows = await prisma.$queryRaw<FoodRow[]>`
    SELECT f.id, f.name, f.description, f.source_url, f.image_url, f.image_attribution, m.scope${rank}
    FROM local_foods f
    CROSS JOIN LATERAL (
      SELECT CASE
        WHEN f.city_id = ${city.id}::uuid
          OR EXISTS (SELECT 1 FROM local_food_places p WHERE p.food_id = f.id AND p.city_id = ${city.id}::uuid AND NOT p.covers_region)
          THEN 'city'
        WHEN EXISTS (
          SELECT 1 FROM local_food_places p JOIN cities l ON l.id = p.city_id
          WHERE p.food_id = f.id AND p.covers_region
            AND l.country_code = f.country_code
            AND l.admin_region IS NOT NULL AND l.admin_region = ${city.admin_region})
          THEN 'region'
        WHEN f.city_id IS NULL AND NOT EXISTS (SELECT 1 FROM local_food_places p WHERE p.food_id = f.id)
          THEN 'country'
      END AS scope
    ) m
    WHERE f.country_code = ${city.country_code} AND m.scope IS NOT NULL
    ORDER BY ${featuredFirst}CASE m.scope WHEN 'city' THEN 0 WHEN 'region' THEN 1 ELSE 2 END, f.name COLLATE "C"`;

  const region = city.admin_region === null ? null : regionDisplayName(city.admin_region);
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    description: row.description,
    scope: row.scope,
    region: row.scope === 'region' ? region : null,
    featuredRank: row.featured_rank ?? null,
    sourceUrl: row.source_url,
    imageUrl: row.image_url,
    imageAttribution: row.image_attribution,
  }));
}
