/**
 * Opt-in HTTP integration suite for curated local foods and the digital passport
 * (npm run test:db, local disposable DB only). Seeds all countries, the 12 featured cities and
 * the dishes of those cities' countries, and removes every row it created afterwards.
 */
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { applyCatalogSeed } from '../../src/seed/catalogSeed.js';
import { loadCatalogSeed } from '../../src/seed/catalogSeedData.js';
import { applyLocalFoodsSeed, loadLocalFoodsSeed } from '../../src/seed/localFoodsSeed.js';
import { TEST_DATABASE_URL_VARIABLE, readLocalTestDatabaseUrl } from './localTestDatabase.js';

const connectionString = readLocalTestDatabaseUrl();
if (connectionString === undefined) {
  throw new Error(`${TEST_DATABASE_URL_VARIABLE} must be set to run the database integration suite.`);
}
process.env['DATABASE_URL'] = 'postgresql://unused:unused@127.0.0.1:1/unused_test';

const testPrisma = vi.hoisted(async () => {
  const { PrismaPg } = await import('@prisma/adapter-pg');
  const { PrismaClient } = await import('../../src/generated/prisma/client.js');
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env['TRIPLY_TEST_DATABASE_URL'] }) });
});
vi.mock('../../src/config/database.js', async () => ({ prisma: await testPrisma, disconnectDatabase: vi.fn() }));

const { app } = await import('../../src/app.js');

const client = new pg.Client({ connectionString });
const dir = new URL('../../prisma/seed-data/', import.meta.url);
const fullSeed = loadCatalogSeed(fileURLToPath(new URL('countries.json', dir)), fileURLToPath(new URL('cities.json', dir)));
const seed = { countries: fullSeed.countries, cities: fullSeed.cities.filter((city) => city.isFeatured) };
const seededSlugs = new Set(seed.cities.map((city) => city.slug));
const allFoods = loadLocalFoodsSeed(fileURLToPath(new URL('local-foods.json', dir)));
// Only the specialities of the seeded cities; every country-level dish.
const foods = allFoods.filter((food) => food.city === null || seededSlugs.has(food.city));

const BROWSER = { Origin: 'http://localhost:5173', 'X-Requested-With': 'XMLHttpRequest' };
const authed = (token: string) => ({ Authorization: `Bearer ${token}` });

async function register(email: string): Promise<string> {
  const res = await request(app).post('/api/v1/auth/register').set(BROWSER).send({ email, password: 'correct horse battery', displayName: 'Traveller' });
  expect(res.status).toBe(201);
  return res.body.data.accessToken;
}

async function cleanUp(): Promise<void> {
  await client.query('DELETE FROM country_visits');
  await client.query('DELETE FROM local_foods');
  await client.query('DELETE FROM trip_destinations');
  await client.query('DELETE FROM trips');
  await client.query('DELETE FROM favorites');
  await client.query('DELETE FROM users');
  await client.query('DELETE FROM cities');
  await client.query('DELETE FROM countries');
}

describe('local foods and passport against PostgreSQL', () => {
  beforeAll(async () => {
    await client.connect();
    const { rows } = await client.query<{ n: string }>(
      'SELECT (SELECT count(*) FROM users) + (SELECT count(*) FROM cities) + (SELECT count(*) FROM local_foods) AS n',
    );
    if (Number(rows[0]!.n) !== 0) throw new Error('The test database is not empty; use a fresh disposable database.');
    await applyCatalogSeed(client, seed);
  });

  afterAll(async () => {
    await cleanUp();
    await client.end();
    await (await testPrisma).$disconnect();
  });

  describe('local foods seed', () => {
    it('inserts every dish once and is idempotent', async () => {
      const first = await applyLocalFoodsSeed(client, foods);
      expect(first).toEqual({ inserted: foods.length, updated: 0, unchanged: 0 });
      const second = await applyLocalFoodsSeed(client, foods);
      expect(second).toEqual({ inserted: 0, updated: 0, unchanged: foods.length });
    });

    it('updates a changed description and leaves other rows alone', async () => {
      const changed = foods.map((food) => (food.name === 'Boyoz' ? { ...food, description: 'Changed text.' } : food));
      expect(await applyLocalFoodsSeed(client, changed)).toEqual({ inserted: 0, updated: 1, unchanged: foods.length - 1 });
      await applyLocalFoodsSeed(client, foods);
    });

    it('rolls back everything when a city is unknown or in another country', async () => {
      const before = Number((await client.query<{ n: string }>('SELECT count(*) AS n FROM local_foods')).rows[0]!.n);
      const extra = { countryCode: 'TR', name: 'New dish', description: 'Text.', sourceUrl: null };
      await expect(applyLocalFoodsSeed(client, [{ ...extra, city: null }, { ...extra, name: 'Other', city: 'atlantis' }])).rejects.toThrow(/Unknown city/);
      await expect(applyLocalFoodsSeed(client, [{ ...extra, city: 'paris' }])).rejects.toThrow(/not in TR/);
      expect(Number((await client.query<{ n: string }>('SELECT count(*) AS n FROM local_foods')).rows[0]!.n)).toBe(before);
    });
  });

  describe('GET /destinations/:slug/foods', () => {
    it("returns Izmir's specialities first, then Türkiye's dishes, without Istanbul's", async () => {
      const res = await request(app).get('/api/v1/destinations/izmir/foods');
      expect(res.status).toBe(200);
      const names = res.body.data.map((food: { name: string }) => food.name);
      const scopes = res.body.data.map((food: { scope: string }) => food.scope);
      expect(names.slice(0, 2).sort()).toEqual(['Boyoz', 'Kumru']);
      expect(scopes.slice(0, 2)).toEqual(['city', 'city']);
      expect(names).toContain('Baklava');
      expect(names).not.toContain('Simit');
      expect(scopes.lastIndexOf('city')).toBeLessThan(scopes.indexOf('country'));
      expect(res.body.data[0]).toMatchObject({ description: expect.any(String), sourceUrl: expect.stringMatching(/^https:\/\//), imageUrl: null });
    });

    it('returns an empty list for a destination whose country has no dishes yet', async () => {
      await client.query(`DELETE FROM local_foods WHERE country_code = 'AU'`);
      const res = await request(app).get('/api/v1/destinations/sydney/foods');
      expect(res.status).toBe(200);
      expect(res.body.data).toEqual([]);
      await applyLocalFoodsSeed(client, foods);
    });

    it('answers 404 for an unknown destination', async () => {
      const res = await request(app).get('/api/v1/destinations/atlantis/foods');
      expect(res.status).toBe(404);
      expect(res.body.code).toBe('DESTINATION_NOT_FOUND');
    });
  });

  describe('passport', () => {
    let alice: string;
    let bob: string;

    beforeAll(async () => {
      alice = await register('alice.passport@example.com');
      bob = await register('bob.passport@example.com');
    });

    it('starts empty, with the size of the world from the catalog', async () => {
      const res = await request(app).get('/api/v1/users/me/passport').set(authed(alice));
      expect(res.status).toBe(200);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.body.data).toEqual({
        stamps: [],
        stats: { countries: 0, totalCountries: seed.countries.length, percentOfWorld: 0, continents: 0, continentsVisited: [] },
      });
    });

    it('stamps a country (201), then again without changing it (200)', async () => {
      const first = await request(app).put('/api/v1/users/me/passport/hu').set(authed(alice)).send({ firstVisitedOn: '2019-07-14' });
      expect(first.status).toBe(201);
      expect(first.body.data.stamps).toEqual([
        expect.objectContaining({ countryCode: 'HU', country: 'Hungary', flagEmoji: '🇭🇺', continent: 'Europe', firstVisitedOn: '2019-07-14', source: 'MANUAL', tripId: null }),
      ]);
      const again = await request(app).put('/api/v1/users/me/passport/HU').set(authed(alice));
      expect(again.status).toBe(200);
      expect(again.body.data.stamps[0].firstVisitedOn).toBe('2019-07-14');
    });

    it('changes or clears the date only when it is sent', async () => {
      const changed = await request(app).put('/api/v1/users/me/passport/HU').set(authed(alice)).send({ firstVisitedOn: '2018-05-01' });
      expect(changed.body.data.stamps[0].firstVisitedOn).toBe('2018-05-01');
      const cleared = await request(app).put('/api/v1/users/me/passport/HU').set(authed(alice)).send({ firstVisitedOn: null });
      expect(cleared.body.data.stamps[0].firstVisitedOn).toBeNull();
    });

    it('counts countries, continents and the share of the world', async () => {
      await request(app).put('/api/v1/users/me/passport/JP').set(authed(alice));
      const res = await request(app).put('/api/v1/users/me/passport/FR').set(authed(alice));
      const { stats, stamps } = res.body.data;
      expect(stamps.map((stamp: { countryCode: string }) => stamp.countryCode)).toEqual(['HU', 'JP', 'FR']);
      expect(stats).toMatchObject({ countries: 3, continents: 2, continentsVisited: ['Asia', 'Europe'] });
      expect(stats.percentOfWorld).toBe(Math.round((3 / seed.countries.length) * 1000) / 10);
    });

    it('rejects a future date, unknown fields and unknown countries', async () => {
      const future = await request(app).put('/api/v1/users/me/passport/IT').set(authed(alice)).send({ firstVisitedOn: '2999-01-01' });
      expect(future.status).toBe(400);
      expect(future.body.details[0].field).toBe('firstVisitedOn');
      expect((await request(app).put('/api/v1/users/me/passport/IT').set(authed(alice)).send({ source: 'TRIP' })).status).toBe(400);
      const unknown = await request(app).put('/api/v1/users/me/passport/XX').set(authed(alice));
      expect(unknown.status).toBe(404);
      expect(unknown.body.code).toBe('COUNTRY_NOT_FOUND');
    });

    it("keeps each user's passport private", async () => {
      const res = await request(app).get('/api/v1/users/me/passport').set(authed(bob));
      expect(res.body.data.stamps).toEqual([]);
      expect((await request(app).delete('/api/v1/users/me/passport/HU').set(authed(bob))).status).toBe(204);
      const alices = await request(app).get('/api/v1/users/me/passport').set(authed(alice));
      expect(alices.body.data.stats.countries).toBe(3);
    });

    it('removes a stamp, idempotently', async () => {
      expect((await request(app).delete('/api/v1/users/me/passport/JP').set(authed(alice))).status).toBe(204);
      expect((await request(app).delete('/api/v1/users/me/passport/JP').set(authed(alice))).status).toBe(204);
      const res = await request(app).get('/api/v1/users/me/passport').set(authed(alice));
      expect(res.body.data.stamps.map((stamp: { countryCode: string }) => stamp.countryCode)).toEqual(['HU', 'FR']);
    });

    it('protects stamped countries and removes stamps with their user', async () => {
      await expect(client.query(`DELETE FROM countries WHERE code = 'HU'`)).rejects.toThrow(/foreign key/i);
      await client.query(`DELETE FROM users WHERE email = 'alice.passport@example.com'`);
      expect(Number((await client.query<{ n: string }>('SELECT count(*) AS n FROM country_visits')).rows[0]!.n)).toBe(0);
    });

    it('enforces the stamp CHECK constraints without the API', async () => {
      const { rows } = await client.query<{ id: string }>(`SELECT id FROM users WHERE email = 'bob.passport@example.com'`);
      await expect(
        client.query(`INSERT INTO country_visits (user_id, country_code, first_visited_on) VALUES ($1, 'TR', '1850-01-01')`, [rows[0]!.id]),
      ).rejects.toThrow(/country_visits_first_visited_on_range/);
      await expect(
        client.query(`INSERT INTO country_visits (user_id, country_code, trip_id) VALUES ($1, 'TR', gen_random_uuid())`, [rows[0]!.id]),
      ).rejects.toThrow(/country_visits_trip_matches_source|foreign key/);
    });
  });
});
