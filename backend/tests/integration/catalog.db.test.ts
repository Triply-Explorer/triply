/**
 * Opt-in database integration suite for the destination catalog migration.
 *
 * NOT part of `npm test`. Run it only against a disposable LOCAL PostgreSQL database
 * that already has the migrations applied (docs/database-architecture.md §12.2):
 *
 *   TRIPLY_TEST_DATABASE_URL=postgresql://...@127.0.0.1:<port>/<name containing "test">
 *   npx prisma migrate deploy --config prisma.integration.config.ts
 *   npm run test:db
 *
 * Every test runs inside a transaction that is rolled back afterwards, so the suite
 * leaves no rows behind. Expected failures are isolated with savepoints.
 */
import pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildCitySearchName, normalizeSearchText } from '../../src/utils/searchNormalization.js';
import { FRONTEND_DESTINATION_SLUGS, MAX_SLUG_LENGTH, isValidSlug } from '../../src/utils/slug.js';
import { TEST_DATABASE_URL_VARIABLE, readLocalTestDatabaseUrl } from './localTestDatabase.js';

const connectionString = readLocalTestDatabaseUrl();
if (connectionString === undefined) {
  throw new Error(`${TEST_DATABASE_URL_VARIABLE} must be set to run the database integration suite.`);
}

/** PostgreSQL SQLSTATE codes asserted below. */
const PG = {
  uniqueViolation: '23505',
  checkViolation: '23514',
  foreignKeyViolation: '23503',
  notNullViolation: '23502',
  stringTooLong: '22001',
  invalidEnumValue: '22P02',
} as const;

const client = new pg.Client({ connectionString });

interface CountryRow {
  code?: string;
  iso3?: string | null;
  name?: string;
  search_name?: string;
}

interface CityRow {
  slug?: string;
  country_code?: string;
  name?: string;
  local_name?: string | null;
  admin_region?: string | null;
  search_name?: string;
  continent?: string;
  latitude?: number;
  longitude?: number;
  timezone?: string;
  description?: string | null;
  geonames_id?: number | null;
  wikidata_id?: string | null;
}

async function insertRow(table: 'countries' | 'cities', row: object): Promise<Record<string, unknown>> {
  const entries = Object.entries(row);
  const columns = entries.map(([column]) => `"${column}"`).join(', ');
  const placeholders = entries.map((_, index) => `$${index + 1}`).join(', ');
  const result = await client.query(
    `INSERT INTO "${table}" (${columns}) VALUES (${placeholders}) RETURNING *`,
    entries.map(([, value]) => value),
  );
  return result.rows[0] as Record<string, unknown>;
}

function insertCountry(overrides: CountryRow = {}): Promise<Record<string, unknown>> {
  return insertRow('countries', {
    code: 'TR',
    iso3: 'TUR',
    name: 'Türkiye',
    search_name: 'turkiye',
    ...overrides,
  });
}

let slugCounter = 0;

function insertCity(overrides: CityRow = {}): Promise<Record<string, unknown>> {
  slugCounter += 1;
  return insertRow('cities', {
    slug: `test-city-${slugCounter}`,
    country_code: 'TR',
    name: 'Test City',
    search_name: 'test city',
    continent: 'ASIA',
    latitude: 41.0082,
    longitude: 28.9784,
    timezone: 'Europe/Istanbul',
    ...overrides,
  });
}

/** Runs a statement that must fail, inside a savepoint so the test transaction stays usable. */
async function expectViolation(
  run: () => Promise<unknown>,
  code: string,
  constraint?: string,
): Promise<void> {
  await client.query('SAVEPOINT expected_failure');
  let error: unknown;
  try {
    await run();
  } catch (caught) {
    error = caught;
  }
  if (error === undefined) {
    await client.query('RELEASE SAVEPOINT expected_failure');
    throw new Error(`Expected PostgreSQL error ${code}${constraint ? ` (${constraint})` : ''}, but the statement succeeded.`);
  }
  await client.query('ROLLBACK TO SAVEPOINT expected_failure');
  expect(error).toBeInstanceOf(pg.DatabaseError);
  const dbError = error as pg.DatabaseError;
  expect(dbError.code).toBe(code);
  if (constraint !== undefined) {
    expect(dbError.constraint).toBe(constraint);
  }
}

beforeAll(async () => {
  await client.connect();
  const applied = await client.query(
    `SELECT 1 FROM "_prisma_migrations"
      WHERE migration_name LIKE '%\\_init_destination_catalog'
        AND finished_at IS NOT NULL AND rolled_back_at IS NULL`,
  );
  if (applied.rowCount !== 1) {
    throw new Error('The init_destination_catalog migration is not applied to the test database. Run prisma migrate deploy with prisma.integration.config.ts first.');
  }
  const rows = await client.query('SELECT (SELECT count(*) FROM countries) + (SELECT count(*) FROM cities) AS n');
  if (Number(rows.rows[0].n) !== 0) {
    throw new Error('The test database catalog is not empty; use a fresh disposable database.');
  }
});

afterAll(async () => {
  await client.end();
});

beforeEach(async () => {
  await client.query('BEGIN');
});

afterEach(async () => {
  await client.query('ROLLBACK');
});

describe('countries', () => {
  it('1. accepts a valid country', async () => {
    const row = await insertCountry();
    expect(row).toMatchObject({ code: 'TR', iso3: 'TUR', name: 'Türkiye', search_name: 'turkiye' });
  });

  it('accepts a country without an ISO3 code', async () => {
    const row = await insertCountry({ code: 'XK', iso3: null, name: 'Kosovo', search_name: 'kosovo' });
    expect(row.iso3).toBeNull();
  });

  it('4. rejects a duplicate country code', async () => {
    await insertCountry();
    await expectViolation(
      () => insertCountry({ iso3: 'TRX', name: 'Other', search_name: 'other' }),
      PG.uniqueViolation,
      'countries_pkey',
    );
  });

  it('rejects a duplicate country name and ISO3 code', async () => {
    await insertCountry();
    await expectViolation(() => insertCountry({ code: 'TX', iso3: 'TXX' }), PG.uniqueViolation, 'countries_name_key');
    await expectViolation(() => insertCountry({ code: 'TX', name: 'Other' }), PG.uniqueViolation, 'countries_iso3_key');
  });

  it.each(['tr', 'T', 'T1', '1R', 'Tr'])('5. rejects the invalid country code %j', async (code) => {
    await expectViolation(() => insertCountry({ code }), PG.checkViolation, 'countries_code_format');
  });

  it('5. rejects a country code longer than two characters', async () => {
    await expectViolation(() => insertCountry({ code: 'TUR' }), PG.stringTooLong);
  });

  it.each(['tur', 'TU', 'TU1', 'T R'])('6. rejects the invalid ISO3 code %j', async (iso3) => {
    await expectViolation(() => insertCountry({ iso3 }), PG.checkViolation, 'countries_iso3_format');
  });

  it.each(['', ' ', '\t\n', '　'])('13. rejects the blank country name %j', async (name) => {
    await expectViolation(() => insertCountry({ name }), PG.checkViolation, 'countries_name_not_blank');
  });

  it('13. rejects a blank country search name', async () => {
    await expectViolation(() => insertCountry({ search_name: '  ' }), PG.checkViolation, 'countries_search_name_not_blank');
  });
});

describe('cities', () => {
  beforeEach(async () => {
    await insertCountry();
  });

  it('2. accepts a valid city', async () => {
    const row = await insertCity({
      slug: 'istanbul',
      name: 'Istanbul',
      local_name: 'İstanbul',
      search_name: buildCitySearchName('Istanbul', 'İstanbul'),
      geonames_id: 745044,
      wikidata_id: 'Q406',
    });
    expect(row).toMatchObject({
      slug: 'istanbul',
      country_code: 'TR',
      name: 'Istanbul',
      local_name: 'İstanbul',
      search_name: 'istanbul',
      continent: 'ASIA',
      latitude: 41.0082,
      longitude: 28.9784,
      description: null,
      geonames_id: 745044,
      wikidata_id: 'Q406',
    });
  });

  it('3. generates a version 4 UUID for the id', async () => {
    const first = await insertCity();
    const second = await insertCity();
    const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
    expect(first.id).toMatch(uuidV4);
    expect(second.id).toMatch(uuidV4);
    expect(first.id).not.toBe(second.id);
  });

  it('7. rejects a duplicate slug', async () => {
    await insertCity({ slug: 'paris' });
    await expectViolation(() => insertCity({ slug: 'paris' }), PG.uniqueViolation, 'cities_slug_key');
  });

  it('8. allows identical city names with different slugs', async () => {
    await insertCountry({ code: 'US', iso3: 'USA', name: 'United States', search_name: 'united states' });
    await insertCity({ slug: 'paris', name: 'Paris', search_name: 'paris', country_code: 'TR' });
    await insertCity({ slug: 'paris-texas-us', name: 'Paris', search_name: 'paris', country_code: 'US', admin_region: 'Texas' });
    const result = await client.query(`SELECT count(*)::int AS n FROM cities WHERE name = 'Paris'`);
    expect(result.rows[0].n).toBe(2);
  });

  it('9. rejects a city that references a nonexistent country', async () => {
    await expectViolation(() => insertCity({ country_code: 'ZZ' }), PG.foreignKeyViolation, 'cities_country_code_fkey');
  });

  it.each([90.000001, -90.000001, 1000, Number.NaN])('10. rejects the latitude %s', async (latitude) => {
    await expectViolation(() => insertCity({ latitude }), PG.checkViolation, 'cities_latitude_range');
  });

  it.each([180.000001, -180.000001, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
    '11. rejects the longitude %s',
    async (longitude) => {
      await expectViolation(() => insertCity({ longitude }), PG.checkViolation, 'cities_longitude_range');
    },
  );

  it.each([
    [90, 180],
    [-90, -180],
    [90, -180],
    [-90, 180],
    [0, 0],
  ])('12. accepts the boundary coordinates (%s, %s)', async (latitude, longitude) => {
    const row = await insertCity({ latitude, longitude });
    expect(row.latitude).toBe(latitude);
    expect(row.longitude).toBe(longitude);
  });

  it.each(['', ' ', '\t\n', '　'])('13. rejects the blank city name %j', async (name) => {
    await expectViolation(() => insertCity({ name }), PG.checkViolation, 'cities_name_not_blank');
  });

  it.each([
    ['local_name', 'cities_local_name_not_blank'],
    ['admin_region', 'cities_admin_region_not_blank'],
    ['search_name', 'cities_search_name_not_blank'],
    ['timezone', 'cities_timezone_not_blank'],
    ['description', 'cities_description_not_blank'],
  ] as const)('13. rejects a blank %s', async (column, constraint) => {
    await expectViolation(() => insertCity({ [column]: '   ' }), PG.checkViolation, constraint);
    await expectViolation(() => insertCity({ [column]: '' }), PG.checkViolation, constraint);
  });

  it('rejects a missing required column', async () => {
    await expectViolation(
      () => client.query(`INSERT INTO cities (slug, country_code, search_name, continent, latitude, longitude, timezone)
                          VALUES ('no-name', 'TR', 'x', 'ASIA', 0, 0, 'UTC')`),
      PG.notNullViolation,
    );
  });

  it('rejects a continent outside the enum', async () => {
    await expectViolation(() => insertCity({ continent: 'Europe' }), PG.invalidEnumValue);
  });

  it.each([
    'Paris',
    'paris-',
    '-paris',
    'pa--ris',
    'pa ris',
    'pa_ris',
    'parís',
    'paris/texas',
    '',
    'a'.repeat(MAX_SLUG_LENGTH + 1),
  ])('14. rejects the invalid slug %j', async (slug) => {
    expect(isValidSlug(slug)).toBe(false);
    await expectViolation(() => insertCity({ slug }), PG.checkViolation, 'cities_slug_format');
  });

  it('accepts a slug of exactly the maximum length', async () => {
    const slug = 'a'.repeat(MAX_SLUG_LENGTH);
    expect(isValidSlug(slug)).toBe(true);
    await insertCity({ slug });
  });

  it.each(['q42', 'Q0', 'Q042', 'Q', '42', 'Q42a', ' Q42', 'Q-1'])(
    '15. rejects the invalid Wikidata id %j',
    async (wikidataId) => {
      await expectViolation(() => insertCity({ wikidata_id: wikidataId }), PG.checkViolation, 'cities_wikidata_id_format');
    },
  );

  it.each([0, -1, -745044])('16. rejects the non-positive GeoNames id %s', async (geonamesId) => {
    await expectViolation(() => insertCity({ geonames_id: geonamesId }), PG.checkViolation, 'cities_geonames_id_positive');
  });

  it('17. rejects a duplicate non-null GeoNames id', async () => {
    await insertCity({ geonames_id: 745044 });
    await expectViolation(() => insertCity({ geonames_id: 745044 }), PG.uniqueViolation, 'cities_geonames_id_key');
  });

  it('18. rejects a duplicate non-null Wikidata id', async () => {
    await insertCity({ wikidata_id: 'Q406' });
    await expectViolation(() => insertCity({ wikidata_id: 'Q406' }), PG.uniqueViolation, 'cities_wikidata_id_key');
  });

  it('19. allows several cities without external identifiers', async () => {
    await insertCity({ geonames_id: null, wikidata_id: null });
    await insertCity({ geonames_id: null, wikidata_id: null });
    await insertCity();
    const result = await client.query(
      'SELECT count(*)::int AS n FROM cities WHERE geonames_id IS NULL AND wikidata_id IS NULL',
    );
    expect(result.rows[0].n).toBe(3);
  });

  it('20. prevents deleting a country that still contains cities', async () => {
    await insertCity();
    await expectViolation(
      () => client.query(`DELETE FROM countries WHERE code = 'TR'`),
      PG.foreignKeyViolation,
      'cities_country_code_fkey',
    );
  });

  it('20. allows deleting a country without cities', async () => {
    await insertCountry({ code: 'XK', iso3: null, name: 'Kosovo', search_name: 'kosovo' });
    const result = await client.query(`DELETE FROM countries WHERE code = 'XK'`);
    expect(result.rowCount).toBe(1);
  });

  it('21. cascades a country code update to its cities', async () => {
    const city = await insertCity();
    await client.query(`UPDATE countries SET code = 'TX' WHERE code = 'TR'`);
    const result = await client.query('SELECT country_code FROM cities WHERE id = $1', [city.id]);
    expect(result.rows[0].country_code).toBe('TX');
  });

  it('21. still validates the new country code on update', async () => {
    await insertCity();
    await expectViolation(
      () => client.query(`UPDATE countries SET code = 'tx' WHERE code = 'TR'`),
      PG.checkViolation,
      'countries_code_format',
    );
  });

  it.each([
    ['İzmir', 'İzmir'],
    ['Çeşme', 'Çeşme'],
    ['Şanlıurfa', 'Şanlıurfa'],
    ['São Paulo', 'São Paulo'],
    ['Zürich', 'Zürich'],
    ['Kraków', 'Kraków'],
    ['Tokyo', '東京'],
    ['Cairo', 'القاهرة'],
    ['Moscow', 'Москва'],
    ['Athens', 'Αθήνα'],
  ])('22. stores the Unicode names %s / %s unchanged', async (name, localName) => {
    const row = await insertCity({ name, local_name: localName, search_name: buildCitySearchName(name, localName) });
    expect(row.name).toBe(name);
    expect(row.local_name).toBe(localName);
  });

  it('22. finds a city by its normalized search name', async () => {
    await insertCity({ slug: 'izmir', name: 'Izmir', local_name: 'İzmir', search_name: buildCitySearchName('Izmir', 'İzmir') });
    for (const query of ['İzmir', 'IZMIR', 'izmir', 'İZ']) {
      const result = await client.query(
        `SELECT slug FROM cities WHERE search_name LIKE '%' || $1 || '%'`,
        [normalizeSearchText(query)],
      );
      expect(result.rows.map((r) => r.slug)).toEqual(['izmir']);
    }
  });

  it('23. sets created_at and updated_at from the database clock', async () => {
    const row = await insertCity();
    const clock = await client.query('SELECT now() AS now');
    expect(row.created_at).toBeInstanceOf(Date);
    expect((row.created_at as Date).getTime()).toBe((clock.rows[0].now as Date).getTime());
    expect((row.updated_at as Date).getTime()).toBe((row.created_at as Date).getTime());
  });

  it('23. stores timestamps as timestamptz with microsecond precision', async () => {
    const result = await client.query(
      `SELECT data_type, datetime_precision FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name IN ('countries', 'cities')
          AND column_name IN ('created_at', 'updated_at')`,
    );
    expect(result.rows).toHaveLength(4);
    for (const column of result.rows) {
      expect(column).toEqual({ data_type: 'timestamp with time zone', datetime_precision: 6 });
    }
  });

  it('23. does not change updated_at on raw SQL updates (Prisma @updatedAt is client-side)', async () => {
    const city = await insertCity();
    await client.query(`UPDATE cities SET name = 'Renamed' WHERE id = $1`, [city.id]);
    const result = await client.query('SELECT updated_at FROM cities WHERE id = $1', [city.id]);
    expect((result.rows[0].updated_at as Date).getTime()).toBe((city.updated_at as Date).getTime());
  });

  it('24. stores a missing description as NULL and keeps a real one', async () => {
    const withoutDescription = await insertCity();
    const withDescription = await insertCity({ description: 'A city on two continents.' });
    expect(withoutDescription.description).toBeNull();
    expect(withDescription.description).toBe('A city on two continents.');
  });
});

describe('frontend compatibility', () => {
  it('accepts all 12 frontend destination ids as slugs', async () => {
    await insertCountry();
    for (const slug of FRONTEND_DESTINATION_SLUGS) {
      await insertCity({ slug });
    }
    const result = await client.query('SELECT slug FROM cities ORDER BY slug');
    expect(result.rows.map((r) => r.slug)).toEqual([...FRONTEND_DESTINATION_SLUGS].sort());
  });

  it('defines every continent used by the public API labels', async () => {
    const result = await client.query(
      `SELECT e.enumlabel FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
        WHERE t.typname = 'continent' ORDER BY e.enumsortorder`,
    );
    expect(result.rows.map((r) => r.enumlabel)).toEqual([
      'AFRICA',
      'ANTARCTICA',
      'ASIA',
      'EUROPE',
      'NORTH_AMERICA',
      'OCEANIA',
      'SOUTH_AMERICA',
    ]);
  });
});
