/**
 * Opt-in integration suite for the catalog seed (npm run test:db, local disposable DB only).
 * The seed manages its own transactions, so this suite empties the catalog tables before
 * each test and after the last one. It runs only against TRIPLY_TEST_DATABASE_URL.
 */
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { SeedConflictError, applyCatalogSeed, dryRunCatalogSeed } from '../../src/seed/catalogSeed.js';
import { CONTINENT_LABELS, type CatalogSeed, type SeedContinent, loadCatalogSeed } from '../../src/seed/catalogSeedData.js';
import { FRONTEND_DESTINATION_SLUGS } from '../../src/utils/slug.js';
import { TEST_DATABASE_URL_VARIABLE, readLocalTestDatabaseUrl } from './localTestDatabase.js';

const connectionString = readLocalTestDatabaseUrl();
if (connectionString === undefined) {
  throw new Error(`${TEST_DATABASE_URL_VARIABLE} must be set to run the database integration suite.`);
}

const dir = new URL('../../prisma/seed-data/', import.meta.url);
const seed = loadCatalogSeed(fileURLToPath(new URL('countries.json', dir)), fileURLToPath(new URL('cities.json', dir)));
const client = new pg.Client({ connectionString });
const CITY_COUNT = seed.cities.length;

async function count(table: 'countries' | 'cities'): Promise<number> {
  return (await client.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${table}`)).rows[0]!.n;
}

async function emptyCatalog(): Promise<void> {
  await client.query('DELETE FROM cities');
  await client.query('DELETE FROM countries');
}

beforeAll(async () => {
  await client.connect();
  if ((await count('countries')) + (await count('cities')) !== 0) {
    throw new Error('The test database catalog is not empty; use a fresh disposable database.');
  }
});

beforeEach(emptyCatalog);

afterAll(async () => {
  await emptyCatalog();
  await client.end();
});

describe('catalog seed', () => {
  it('dry run plans every row and writes nothing', async () => {
    const plan = await dryRunCatalogSeed(client, seed);
    expect(plan.countries.create).toHaveLength(250);
    expect(plan.cities.create).toHaveLength(CITY_COUNT);
    expect(await count('countries')).toBe(0);
    expect(await count('cities')).toBe(0);
  });

  it('applies once and is idempotent on repeated runs', async () => {
    const first = await applyCatalogSeed(client, seed);
    expect(first.plan.countries.create).toHaveLength(250);
    expect(first.plan.cities.create).toHaveLength(CITY_COUNT);
    const stamps = await client.query('SELECT slug, id, updated_at FROM cities ORDER BY slug');

    const second = await applyCatalogSeed(client, seed);
    expect(second.plan.countries).toMatchObject({ create: [], update: [], unchanged: 250 });
    expect(second.plan.cities).toMatchObject({ create: [], update: [], unchanged: CITY_COUNT });
    expect(second.plan.countries.update).toEqual([]);
    expect(await count('countries')).toBe(250);
    expect(await count('cities')).toBe(CITY_COUNT);
    // Same ids, untouched timestamps: the second run wrote nothing.
    expect((await client.query('SELECT slug, id, updated_at FROM cities ORDER BY slug')).rows).toEqual(stamps.rows);
  });

  it('repairs drifted rows and bumps updated_at', async () => {
    await applyCatalogSeed(client, seed);
    await client.query(`UPDATE cities SET description = 'changed', latitude = 0, updated_at = '2000-01-01' WHERE slug = 'paris'`);

    const dry = await dryRunCatalogSeed(client, seed);
    expect(dry.cities.update).toEqual([
      expect.objectContaining({ key: 'paris', changedColumns: ['latitude', 'description'] }),
    ]);

    await applyCatalogSeed(client, seed);
    const paris = (await client.query(`SELECT latitude, description, updated_at FROM cities WHERE slug = 'paris'`)).rows[0];
    expect(paris.latitude).toBe(48.85341);
    expect(paris.description).toMatch(/^France’s capital/);
    expect((paris.updated_at as Date).getFullYear()).toBeGreaterThan(2000);
  });

  it('leaves rows outside the seed untouched', async () => {
    await applyCatalogSeed(client, seed);
    await client.query(
      `INSERT INTO cities (slug, country_code, name, search_name, continent, latitude, longitude, timezone)
       VALUES ('triply-test-town', 'TR', 'Triply Test Town', 'triply test town', 'ASIA', 37.06, 37.38, 'Europe/Istanbul')`,
    );
    const plan = (await applyCatalogSeed(client, seed)).plan;
    expect(plan.cities.notInSeed).toBe(1);
    expect(await count('cities')).toBe(CITY_COUNT + 1);
  });

  it('stops on a conflict without writing anything', async () => {
    await applyCatalogSeed(client, seed);
    await client.query(`DELETE FROM cities WHERE slug = 'istanbul'`);
    await client.query(`UPDATE cities SET slug = 'constantinople' WHERE slug = 'izmir'`);
    await client.query(`UPDATE cities SET geonames_id = 745044 WHERE slug = 'constantinople'`);
    await client.query(`UPDATE cities SET description = 'drifted' WHERE slug = 'rome'`);

    await expect(applyCatalogSeed(client, seed)).rejects.toBeInstanceOf(SeedConflictError);
    // Nothing was repaired or created: the transaction never wrote.
    expect((await client.query(`SELECT description FROM cities WHERE slug = 'rome'`)).rows[0].description).toBe('drifted');
    expect((await client.query(`SELECT count(*)::int n FROM cities WHERE slug IN ('istanbul', 'izmir')`)).rows[0].n).toBe(0);
  });

  it('rolls back everything when the database rejects a row mid-transaction', async () => {
    // Bypass validation on purpose: countries are upserted first, then the city insert fails a CHECK.
    const broken: CatalogSeed = structuredClone(seed);
    broken.cities[0] = { ...broken.cities[0]!, latitude: 95 };
    await expect(applyCatalogSeed(client, broken)).rejects.toMatchObject({ code: '23514', constraint: 'cities_latitude_range' });
    expect(await count('countries')).toBe(0);
    expect(await count('cities')).toBe(0);
  });

  it('stores the new country and city fields', async () => {
    await applyCatalogSeed(client, seed);
    const tr = (await client.query(`SELECT continent::text, capital, currency_code, languages FROM countries WHERE code = 'TR'`)).rows[0];
    expect(tr).toMatchObject({ continent: 'ASIA', capital: 'Ankara', currency_code: 'TRY' });
    expect(tr.languages[0]).toBe('tr-TR');
    const stats = (await client.query(
      `SELECT count(*) FILTER (WHERE is_featured)::int AS featured, count(*) FILTER (WHERE is_capital)::int AS capitals,
              count(*) FILTER (WHERE country_code = 'TR')::int AS turkish, count(DISTINCT geonames_id)::int AS geonames
         FROM cities`,
    )).rows[0];
    expect(stats).toEqual({
      featured: 12,
      capitals: seed.cities.filter((c) => c.isCapital).length,
      turkish: seed.cities.filter((c) => c.countryCode === 'TR').length,
      geonames: CITY_COUNT,
    });
  });

  it('produces the frontend Destination shape for all 12 featured slugs', async () => {
    await applyCatalogSeed(client, seed);
    const result = await client.query(
      `SELECT ci.slug AS id, ci.name, co.name AS country, ci.country_code AS "countryCode",
              ci.continent, ci.latitude, ci.longitude, ci.description
         FROM cities ci JOIN countries co ON co.code = ci.country_code WHERE ci.is_featured ORDER BY ci.slug`,
    );
    expect(result.rows.map((r) => r.id)).toEqual([...FRONTEND_DESTINATION_SLUGS].sort());
    const istanbul = result.rows.find((r) => r.id === 'istanbul');
    expect({ ...istanbul, continent: CONTINENT_LABELS[istanbul.continent as SeedContinent] }).toMatchObject({
      name: 'Istanbul',
      country: 'Türkiye',
      countryCode: 'TR',
      continent: 'Europe',
      latitude: 41.01384,
      longitude: 28.94966,
    });
    for (const row of result.rows) expect(typeof row.description).toBe('string');
  });
});
