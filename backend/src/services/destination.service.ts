import { prisma } from '../config/database.js';
import { Prisma } from '../generated/prisma/client.js';
import type { Continent } from '../generated/prisma/enums.js';
import type { Destination, DestinationDetail } from '../types/catalog.js';
import { continentLabel } from '../utils/continent.js';
import { countryCodesForAlias } from '../utils/countryAliases.js';
import type { DestinationSort } from '../validators/catalog.validators.js';

export interface DestinationFilters {
  /** Already normalized with normalizeSearchText (never empty). */
  q?: string | undefined;
  /** Upper-case ISO alpha-2. */
  country?: string | undefined;
  continent?: Continent | undefined;
  featured?: boolean | undefined;
  sort?: DestinationSort | undefined;
  page: number;
  limit: number;
}

export interface DestinationPage {
  items: Destination[];
  total: number;
}

export interface DestinationRow {
  slug: string;
  name: string;
  country_name: string;
  country_code: string;
  continent: string;
  latitude: number;
  longitude: number;
  description: string | null;
}

/** api-contract §6.1: description is never null. */
export function describeDestination(description: string | null, name: string, country: string): string {
  return description ?? `${name} is a city in ${country}.`;
}

export function toDestination(row: DestinationRow): Destination {
  return {
    id: row.slug,
    name: row.name,
    country: row.country_name,
    countryCode: row.country_code,
    continent: continentLabel(row.continent),
    latitude: row.latitude,
    longitude: row.longitude,
    description: describeDestination(row.description, row.name, row.country_name),
  };
}

function whereClause(filters: DestinationFilters): Prisma.Sql {
  const conditions: Prisma.Sql[] = [];
  // strpos instead of LIKE: no wildcard escaping, '%' and '_' in a query are plain text.
  if (filters.q !== undefined) {
    // Country aliases ("turkey", "usa", "uk") also match the country they stand for.
    const aliasCodes = countryCodesForAlias(filters.q);
    const alias = aliasCodes.length > 0 ? Prisma.sql` OR c.country_code IN (${Prisma.join(aliasCodes)})` : Prisma.empty;
    conditions.push(Prisma.sql`(strpos(c.search_name, ${filters.q}) > 0 OR strpos(co.search_name, ${filters.q}) > 0${alias})`);
  }
  if (filters.country !== undefined) {
    conditions.push(Prisma.sql`c.country_code = ${filters.country}`);
  }
  if (filters.continent !== undefined) {
    conditions.push(Prisma.sql`c.continent = CAST(${filters.continent} AS continent)`);
  }
  if (filters.featured !== undefined) {
    conditions.push(Prisma.sql`c.is_featured = ${filters.featured}`);
  }
  return conditions.length > 0 ? Prisma.sql`WHERE ${Prisma.join(conditions, ' AND ')}` : Prisma.empty;
}

/**
 * Sort keys use the normalized search_name with the "C" collation, so the order is
 * accent-insensitive and identical on every PostgreSQL installation. The slug is the
 * final tie-breaker, which keeps pages stable.
 */
function orderClause(filters: DestinationFilters): Prisma.Sql {
  const bySlug = Prisma.sql`c.slug COLLATE "C"`;
  switch (filters.sort) {
    case '-name':
      return Prisma.sql`ORDER BY c.search_name COLLATE "C" DESC, ${bySlug}`;
    case 'country':
      return Prisma.sql`ORDER BY co.search_name COLLATE "C", c.search_name COLLATE "C", ${bySlug}`;
    case 'name':
      return Prisma.sql`ORDER BY c.search_name COLLATE "C", ${bySlug}`;
    case '-population':
      return Prisma.sql`ORDER BY c.population DESC NULLS LAST, c.search_name COLLATE "C", ${bySlug}`;
    case 'population':
      return Prisma.sql`ORDER BY c.population ASC NULLS LAST, c.search_name COLLATE "C", ${bySlug}`;
    case undefined:
      // With a search text and no explicit sort, names starting with it come first (§5.1).
      return filters.q === undefined
        ? Prisma.sql`ORDER BY c.search_name COLLATE "C", ${bySlug}`
        : Prisma.sql`ORDER BY starts_with(c.search_name, ${filters.q}) DESC, c.search_name COLLATE "C", ${bySlug}`;
  }
}

/** One page of destinations plus the total: two queries, each with a single JOIN (no N+1). */
export async function listDestinations(filters: DestinationFilters): Promise<DestinationPage> {
  const where = whereClause(filters);
  const offset = (filters.page - 1) * filters.limit;

  const [rows, counts] = await Promise.all([
    prisma.$queryRaw<DestinationRow[]>`
      SELECT c.slug, c.name, co.name AS country_name, c.country_code, c.continent::text AS continent,
             c.latitude, c.longitude, c.description
      FROM cities c
      JOIN countries co ON co.code = c.country_code
      ${where}
      ${orderClause(filters)}
      LIMIT ${filters.limit}::int OFFSET ${offset}::int`,
    prisma.$queryRaw<{ total: number }[]>`
      SELECT count(*)::int AS total
      FROM cities c
      JOIN countries co ON co.code = c.country_code
      ${where}`,
  ]);

  return { items: rows.map(toDestination), total: counts[0]?.total ?? 0 };
}

export interface RandomDestinationFilters {
  country?: string | undefined;
  continent?: Continent | undefined;
  featured?: boolean | undefined;
}

/** One random destination matching the filters, or null when none does. The table is small: ORDER BY random() is fine. */
export async function findRandomDestination(filters: RandomDestinationFilters): Promise<Destination | null> {
  const rows = await prisma.$queryRaw<DestinationRow[]>`
    SELECT c.slug, c.name, co.name AS country_name, c.country_code, c.continent::text AS continent,
           c.latitude, c.longitude, c.description
    FROM cities c
    JOIN countries co ON co.code = c.country_code
    ${whereClause({ ...filters, page: 1, limit: 1 })}
    ORDER BY random()
    LIMIT 1`;
  return rows[0] ? toDestination(rows[0]) : null;
}

/** Destination detail by slug (one query with the country joined), or null when unknown. */
export async function findDestinationBySlug(slug: string): Promise<DestinationDetail | null> {
  const city = await prisma.city.findUnique({
    where: { slug },
    select: {
      slug: true,
      name: true,
      countryCode: true,
      continent: true,
      latitude: true,
      longitude: true,
      description: true,
      localName: true,
      adminRegion: true,
      timezone: true,
      population: true,
      isCapital: true,
      isFeatured: true,
      country: { select: { name: true } },
    },
  });
  if (city === null) {
    return null;
  }

  return {
    id: city.slug,
    name: city.name,
    country: city.country.name,
    countryCode: city.countryCode,
    continent: continentLabel(city.continent),
    latitude: city.latitude,
    longitude: city.longitude,
    description: describeDestination(city.description, city.name, city.country.name),
    localName: city.localName,
    adminRegion: city.adminRegion,
    timezone: city.timezone,
    population: city.population,
    isCapital: city.isCapital,
    isFeatured: city.isFeatured,
    images: [],
    localFoods: [],
  };
}
