import { prisma } from '../config/database.js';
import type { DestinationFood } from '../types/catalog.js';

interface FoodRow {
  id: string;
  name: string;
  description: string;
  source_url: string | null;
  image_url: string | null;
  image_attribution: string | null;
  is_city: boolean;
}

/**
 * The curated dishes of a destination: its own specialities first, then the dishes of its
 * country, each group by name. Returns null when the destination does not exist, and an empty
 * list when no dish has been curated for its country yet (database only, no external call).
 */
export async function listDestinationFoods(slug: string): Promise<DestinationFood[] | null> {
  const cities = await prisma.$queryRaw<{ id: string; country_code: string }[]>`
    SELECT id, country_code FROM cities WHERE slug = ${slug}`;
  const city = cities[0];
  if (city === undefined) return null;

  const rows = await prisma.$queryRaw<FoodRow[]>`
    SELECT f.id, f.name, f.description, f.source_url, f.image_url, f.image_attribution,
           (f.city_id IS NOT NULL) AS is_city
    FROM local_foods f
    WHERE f.country_code = ${city.country_code}
      AND (f.city_id IS NULL OR f.city_id = ${city.id}::uuid)
    ORDER BY is_city DESC, f.name COLLATE "C"`;

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    description: row.description,
    scope: row.is_city ? 'city' : 'country',
    sourceUrl: row.source_url,
    imageUrl: row.image_url,
    imageAttribution: row.image_attribution,
  }));
}
