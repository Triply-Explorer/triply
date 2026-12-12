import { prisma } from '../config/database.js';
import { Prisma } from '../generated/prisma/client.js';
import type { Continent } from '../generated/prisma/enums.js';
import type { Country } from '../types/catalog.js';
import { continentLabel } from '../utils/continent.js';
import { flagEmoji } from '../utils/flagEmoji.js';
import { countryCodesForAlias } from '../utils/countryAliases.js';
import type { CountrySort } from '../validators/catalog.validators.js';

export interface CountryFilters {
  /** Already normalized with normalizeSearchText (never empty). */
  q?: string | undefined;
  /** true → only countries with at least one destination; false or absent → no filter. */
  hasDestinations?: boolean | undefined;
  continent?: Continent | undefined;
  sort: CountrySort;
}

interface CountryRow {
  code: string;
  name: string;
  destination_count: number;
  continent: string | null;
  capital: string | null;
  currency_code: string | null;
  currency_name: string | null;
  languages: string[] | null;
}

/** All matching countries with their destination counts, in one query (counts are aggregated once, no N+1). */
export async function listCountries(filters: CountryFilters): Promise<Country[]> {
  const conditions: Prisma.Sql[] = [];
  if (filters.q !== undefined) {
    const aliasCodes = countryCodesForAlias(filters.q);
    const alias = aliasCodes.length > 0 ? Prisma.sql` OR co.code IN (${Prisma.join(aliasCodes)})` : Prisma.empty;
    conditions.push(Prisma.sql`(strpos(co.search_name, ${filters.q}) > 0${alias})`);
  }
  if (filters.continent !== undefined) {
    conditions.push(Prisma.sql`co.continent = CAST(${filters.continent} AS continent)`);
  }
  if (filters.hasDestinations === true) {
    conditions.push(Prisma.sql`d.n IS NOT NULL`);
  }
  const where = conditions.length > 0 ? Prisma.sql`WHERE ${Prisma.join(conditions, ' AND ')}` : Prisma.empty;
  const order =
    filters.sort === '-destinationCount'
      ? Prisma.sql`ORDER BY destination_count DESC, co.search_name COLLATE "C", co.code`
      : Prisma.sql`ORDER BY co.search_name COLLATE "C", co.code`;

  const rows = await prisma.$queryRaw<CountryRow[]>`
    SELECT co.code, co.name, COALESCE(d.n, 0)::int AS destination_count, co.continent::text AS continent,
           co.capital, co.currency_code, co.currency_name, co.languages
    FROM countries co
    LEFT JOIN (SELECT country_code, count(*) AS n FROM cities GROUP BY country_code) d
      ON d.country_code = co.code
    ${where}
    ${order}`;

  return rows.map((row) => ({
    code: row.code,
    name: row.name,
    continent: row.continent === null ? null : continentLabel(row.continent),
    destinationCount: row.destination_count,
    capital: row.capital,
    currency: row.currency_code === null ? null : { code: row.currency_code, name: row.currency_name },
    languages: row.languages ?? [],
    flagEmoji: flagEmoji(row.code),
  }));
}
