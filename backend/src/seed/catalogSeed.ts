/**
 * Idempotent, transactional seed of the destination catalog (countries, cities).
 *
 * - planCatalogSeed: reads the current rows and classifies every seed record as
 *   create / update / unchanged. Conflicts (an id or name already used by another row)
 *   stop the seed before anything is written.
 * - dryRunCatalogSeed: the plan inside a READ ONLY transaction; writes nothing.
 * - applyCatalogSeed: one transaction that locks both tables against concurrent writers,
 *   re-plans, upserts only the changed rows, re-plans again to verify that nothing is
 *   left to do, and commits. Any error rolls back everything.
 *
 * Rows that are not in the seed are never updated or deleted. City slugs are never
 * renamed: rows are matched by slug, and a GeoNames id already used under another slug
 * is reported as a conflict.
 */
import type { ClientBase } from 'pg';
import {
  type CatalogSeed,
  type CityRow,
  type CountryRow,
  toCityRow,
  toCountryRow,
} from './catalogSeedData.js';

const COUNTRY_COLUMNS = ['iso3', 'name', 'search_name', 'continent', 'capital', 'currency_code', 'currency_name', 'languages'] as const satisfies readonly (keyof CountryRow)[];
const CITY_COLUMNS = [
  'country_code',
  'name',
  'local_name',
  'admin_region',
  'search_name',
  'continent',
  'latitude',
  'longitude',
  'timezone',
  'description',
  'geonames_id',
  'wikidata_id',
  'population',
  'is_capital',
  'is_featured',
] as const satisfies readonly (keyof CityRow)[];

export interface RowUpdate<R> {
  key: string;
  changedColumns: string[];
  row: R;
}

export interface TablePlan<R> {
  create: R[];
  update: RowUpdate<R>[];
  unchanged: number;
  /** Existing rows that are not part of the seed (left untouched). */
  notInSeed: number;
}

export interface CatalogSeedPlan {
  countries: TablePlan<CountryRow>;
  cities: TablePlan<CityRow>;
}

export class SeedConflictError extends Error {
  constructor(readonly conflicts: string[]) {
    super(`Seed conflicts with existing data (nothing was written):\n- ${conflicts.join('\n- ')}`);
    this.name = 'SeedConflictError';
  }
}

type DbRow = Record<string, unknown>;

/** Scalars by identity, arrays (languages) element by element. */
function sameValue(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((value, i) => Object.is(value, b[i]));
  return Object.is(a, b);
}

/** Pure comparison of desired rows against existing rows (exported for unit tests). */
export function diffRows<R extends object>(
  desired: R[],
  existing: Map<string, DbRow>,
  keyOf: (row: R) => string,
  columns: readonly (keyof R & string)[],
): TablePlan<R> {
  const plan: TablePlan<R> = { create: [], update: [], unchanged: 0, notInSeed: 0 };
  const desiredKeys = new Set<string>();
  for (const row of desired) {
    const key = keyOf(row);
    desiredKeys.add(key);
    const current = existing.get(key);
    if (current === undefined) {
      plan.create.push(row);
      continue;
    }
    const changedColumns = columns.filter((column) => !sameValue(row[column] ?? null, current[column] ?? null));
    if (changedColumns.length === 0) plan.unchanged += 1;
    else plan.update.push({ key, changedColumns, row });
  }
  plan.notInSeed = [...existing.keys()].filter((key) => !desiredKeys.has(key)).length;
  return plan;
}

/** Conflicts that a plain upsert would turn into unique violations or silent renames. */
export function findConflicts(
  countries: CountryRow[],
  cities: CityRow[],
  existingCountries: DbRow[],
  existingCities: DbRow[],
): string[] {
  const conflicts: string[] = [];
  for (const country of countries) {
    for (const row of existingCountries) {
      if (row.code === country.code) continue;
      if (row.name === country.name) conflicts.push(`country name "${country.name}" is used by ${String(row.code)}, seed expects ${country.code}`);
      if (country.iso3 !== null && row.iso3 === country.iso3) conflicts.push(`ISO3 ${country.iso3} is used by ${String(row.code)}, seed expects ${country.code}`);
    }
  }
  // Indexed lookups: thousands of seed cities must not mean a nested loop.
  const bySlug = new Map(existingCities.map((row) => [row.slug, row]));
  const byGeonames = new Map(existingCities.filter((row) => row.geonames_id != null).map((row) => [row.geonames_id, row]));
  const byWikidata = new Map(existingCities.filter((row) => row.wikidata_id != null).map((row) => [row.wikidata_id, row]));
  for (const city of cities) {
    const sameSlug = bySlug.get(city.slug);
    if (sameSlug && sameSlug.geonames_id != null && sameSlug.geonames_id !== city.geonames_id) {
      conflicts.push(`slug ${city.slug} belongs to GeoNames ${String(sameSlug.geonames_id)}, seed has ${city.geonames_id}`);
    }
    const sameGeonames = byGeonames.get(city.geonames_id);
    if (sameGeonames && sameGeonames.slug !== city.slug) {
      conflicts.push(`GeoNames ${city.geonames_id} already exists as slug ${String(sameGeonames.slug)}, seed expects ${city.slug}`);
    }
    const sameWikidata = city.wikidata_id === null ? undefined : byWikidata.get(city.wikidata_id);
    if (sameWikidata && sameWikidata.slug !== city.slug) {
      conflicts.push(`Wikidata ${city.wikidata_id} already exists as slug ${String(sameWikidata.slug)}`);
    }
  }
  return conflicts;
}

async function readExisting(client: ClientBase, seed: CatalogSeed) {
  const countries = await client.query<DbRow>(`SELECT code, ${COUNTRY_COLUMNS.join(', ')} FROM countries`);
  const geonamesIds = seed.cities.map((city) => city.geonamesId);
  const wikidataIds = seed.cities.flatMap((city) => (city.wikidataId ? [city.wikidataId] : []));
  const cities = await client.query<DbRow>(
    `SELECT slug, ${CITY_COLUMNS.join(', ')} FROM cities
      WHERE slug = ANY($1::text[]) OR geonames_id = ANY($2::int[]) OR wikidata_id = ANY($3::text[])`,
    [seed.cities.map((city) => city.slug), geonamesIds, wikidataIds],
  );
  const cityCount = await client.query<{ n: number }>('SELECT count(*)::int AS n FROM cities');
  return { countries: countries.rows, cities: cities.rows, cityCount: cityCount.rows[0]?.n ?? 0 };
}

export async function planCatalogSeed(client: ClientBase, seed: CatalogSeed): Promise<CatalogSeedPlan> {
  const countryRows = seed.countries.map(toCountryRow);
  const cityRows = seed.cities.map(toCityRow);
  const existing = await readExisting(client, seed);

  const conflicts = findConflicts(countryRows, cityRows, existing.countries, existing.cities);
  if (conflicts.length > 0) throw new SeedConflictError(conflicts);

  const countries = diffRows(
    countryRows,
    new Map(existing.countries.map((row) => [String(row.code), row])),
    (row) => row.code,
    COUNTRY_COLUMNS,
  );
  const existingCitiesBySlug = new Map(existing.cities.map((row) => [String(row.slug), row]));
  const cities = diffRows(cityRows, existingCitiesBySlug, (row) => row.slug, CITY_COLUMNS);
  cities.notInSeed = existing.cityCount - cities.update.length - cities.unchanged;
  return { countries, cities };
}

export async function dryRunCatalogSeed(client: ClientBase, seed: CatalogSeed): Promise<CatalogSeedPlan> {
  await client.query('BEGIN READ ONLY');
  try {
    return await planCatalogSeed(client, seed);
  } finally {
    await client.query('ROLLBACK');
  }
}

async function upsertCountries(client: ClientBase, rows: CountryRow[]): Promise<void> {
  if (rows.length === 0) return;
  await client.query(
    `INSERT INTO countries (code, ${COUNTRY_COLUMNS.join(', ')})
     SELECT code, ${COUNTRY_COLUMNS.join(', ')}
       FROM json_to_recordset($1::json) AS r(
         code text, iso3 text, name text, search_name text, continent continent,
         capital text, currency_code text, currency_name text, languages text[])
     ON CONFLICT (code) DO UPDATE
       SET ${COUNTRY_COLUMNS.map((column) => `${column} = EXCLUDED.${column}`).join(', ')},
           updated_at = CURRENT_TIMESTAMP`,
    [JSON.stringify(rows)],
  );
}

async function upsertCities(client: ClientBase, rows: CityRow[]): Promise<void> {
  if (rows.length === 0) return;
  const assignments = CITY_COLUMNS.map((column) => `${column} = EXCLUDED.${column}`).join(', ');
  await client.query(
    `INSERT INTO cities (slug, ${CITY_COLUMNS.join(', ')})
     SELECT slug, ${CITY_COLUMNS.join(', ')}
       FROM json_to_recordset($1::json) AS r(
         slug text, country_code text, name text, local_name text, admin_region text,
         search_name text, continent continent, latitude double precision,
         longitude double precision, timezone text, description text,
         geonames_id integer, wikidata_id text, population integer,
         is_capital boolean, is_featured boolean)
     ON CONFLICT (slug) DO UPDATE SET ${assignments}, updated_at = CURRENT_TIMESTAMP`,
    [JSON.stringify(rows)],
  );
}

export interface ApplyResult {
  plan: CatalogSeedPlan;
}

/** Applies the seed in one transaction. Safe to run repeatedly: a second run changes nothing. */
export async function applyCatalogSeed(client: ClientBase, seed: CatalogSeed): Promise<ApplyResult> {
  await client.query('BEGIN');
  try {
    await client.query(`SET LOCAL lock_timeout = '10s'`);
    await client.query(`SET LOCAL statement_timeout = '60s'`);
    // Blocks other writers (and a second seed run) until COMMIT; readers are not blocked.
    await client.query('LOCK TABLE countries, cities IN SHARE ROW EXCLUSIVE MODE');

    const plan = await planCatalogSeed(client, seed);
    await upsertCountries(client, [...plan.countries.create, ...plan.countries.update.map((u) => u.row)]);
    await upsertCities(client, [...plan.cities.create, ...plan.cities.update.map((u) => u.row)]);

    const check = await planCatalogSeed(client, seed);
    const pending =
      check.countries.create.length + check.countries.update.length + check.cities.create.length + check.cities.update.length;
    if (pending !== 0) throw new Error(`Seed verification failed: ${pending} rows still differ after the upsert.`);

    await client.query('COMMIT');
    return { plan };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

export function summarizePlan(plan: CatalogSeedPlan): string {
  const line = (label: string, table: TablePlan<object>) =>
    `${label}: create ${table.create.length}, update ${table.update.length}, unchanged ${table.unchanged}, not in seed (untouched) ${table.notInSeed}`;
  const updates = [...plan.countries.update, ...plan.cities.update].map(
    (u) => `  update ${u.key}: ${u.changedColumns.join(', ')}`,
  );
  return [line('countries', plan.countries), line('cities', plan.cities), ...updates].join('\n');
}
