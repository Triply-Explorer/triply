import { prisma } from '../config/database.js';
import type { Destination } from '../types/catalog.js';
import { AppError } from '../utils/AppError.js';
import { type DestinationRow, toDestination } from './destination.service.js';

export interface FavoritePage {
  items: Destination[];
  total: number;
}

const notFound = () => new AppError('Destination not found', 404, 'DESTINATION_NOT_FOUND');

/** The user's favorite cities, newest first, as catalog Destination objects. */
export async function listFavorites(userId: string, page: number, limit: number): Promise<FavoritePage> {
  const offset = (page - 1) * limit;
  const [rows, counts] = await Promise.all([
    prisma.$queryRaw<DestinationRow[]>`
      SELECT c.slug, c.name, co.name AS country_name, c.country_code, c.continent::text AS continent,
             c.latitude, c.longitude, c.description
      FROM favorites f
      JOIN cities c ON c.id = f.city_id
      JOIN countries co ON co.code = c.country_code
      WHERE f.user_id = ${userId}::uuid
      ORDER BY f.created_at DESC, c.slug COLLATE "C"
      LIMIT ${limit}::int OFFSET ${offset}::int`,
    prisma.$queryRaw<{ total: number }[]>`
      SELECT count(*)::int AS total FROM favorites f WHERE f.user_id = ${userId}::uuid AND f.city_id IS NOT NULL`,
  ]);
  return { items: rows.map(toDestination), total: counts[0]?.total ?? 0 };
}

async function findCity(slug: string): Promise<{ id: string; destination: Destination }> {
  const rows = await prisma.$queryRaw<(DestinationRow & { id: string })[]>`
    SELECT c.id, c.slug, c.name, co.name AS country_name, c.country_code, c.continent::text AS continent,
           c.latitude, c.longitude, c.description
    FROM cities c JOIN countries co ON co.code = c.country_code
    WHERE c.slug = ${slug}`;
  const row = rows[0];
  if (row === undefined) throw notFound();
  return { id: row.id, destination: toDestination(row) };
}

/** Idempotent: `created` is false when the city was already a favorite. */
export async function addFavorite(userId: string, slug: string): Promise<{ created: boolean; destination: Destination }> {
  const city = await findCity(slug);
  const inserted = await prisma.$queryRaw<{ id: string }[]>`
    INSERT INTO favorites (user_id, city_id) VALUES (${userId}::uuid, ${city.id}::uuid)
    ON CONFLICT (user_id, city_id) DO NOTHING
    RETURNING id`;
  return { created: inserted.length > 0, destination: city.destination };
}

/** Idempotent: removing a city that is not a favorite succeeds too. */
export async function removeFavorite(userId: string, slug: string): Promise<void> {
  const city = await findCity(slug);
  await prisma.$executeRaw`DELETE FROM favorites WHERE user_id = ${userId}::uuid AND city_id = ${city.id}::uuid`;
}
