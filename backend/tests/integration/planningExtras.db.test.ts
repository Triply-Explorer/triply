/**
 * Opt-in HTTP integration suite (npm run test:db, local disposable DB only) for the country
 * guide, the route suggestion and the place search configuration.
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
// Only dishes whose every city is seeded (or that name none: country dishes).
const foods = allFoods.filter(
  (food) => (food.city === null || seededSlugs.has(food.city)) && (food.places ?? []).every((place) => seededSlugs.has(place.city)),
);

const BROWSER = { Origin: 'http://localhost:5173', 'X-Requested-With': 'XMLHttpRequest' };
const authed = (token: string) => ({ Authorization: `Bearer ${token}` });

async function register(email: string): Promise<string> {
  const res = await request(app).post('/api/v1/auth/register').set(BROWSER).send({ email, password: 'correct horse battery', displayName: 'Traveller' });
  expect(res.status).toBe(201);
  return res.body.data.accessToken;
}

async function cleanUp(): Promise<void> {
  await client.query('DELETE FROM local_foods');
  await client.query('DELETE FROM trip_destinations');
  await client.query('DELETE FROM trips');
  await client.query('DELETE FROM users');
  await client.query('DELETE FROM cities');
  await client.query('DELETE FROM countries');
}

describe('country guide, route suggestion and place search against PostgreSQL', () => {
  let token: string;

  beforeAll(async () => {
    await client.connect();
    const { rows } = await client.query<{ n: string }>('SELECT (SELECT count(*) FROM users) + (SELECT count(*) FROM cities) AS n');
    if (Number(rows[0]!.n) !== 0) throw new Error('The test database is not empty; use a fresh disposable database.');
    await applyCatalogSeed(client, seed);
    await applyLocalFoodsSeed(client, foods);
    token = await register('route.planner@example.com');
  });

  afterAll(async () => {
    await cleanUp();
    await client.end();
    await (await testPrisma).$disconnect();
  });

  it('returns a country guide with destinations and dishes', async () => {
    const res = await request(app).get('/api/v1/countries/tr');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toMatch(/public/);
    const guide = res.body.data;
    expect(guide).toMatchObject({ code: 'TR', flagEmoji: '🇹🇷', currency: { code: 'TRY' } });
    expect(guide.topDestinations.map((c: { id: string }) => c.id)).toEqual(expect.arrayContaining(['istanbul']));
    const populations = guide.topDestinations.map((c: { population: number | null }) => c.population ?? 0);
    expect(populations).toEqual([...populations].sort((a: number, b: number) => b - a));
    expect(guide.localFoods.length).toBeGreaterThan(0);
    const firstCity = guide.localFoods.findIndex((f: { city: unknown }) => f.city !== null);
    if (firstCity >= 0) expect(guide.localFoods.slice(firstCity).every((f: { city: unknown }) => f.city !== null)).toBe(true);
    expect((await request(app).get('/api/v1/countries/ZZ')).status).toBe(404);
  });

  it('suggests a shorter order for a zigzag trip, without changing it', async () => {
    const trip = await request(app)
      .post('/api/v1/trips')
      .set(authed(token))
      .send({ name: 'Zigzag', startDate: '2027-05-01', endDate: '2027-05-10', cityIds: ['istanbul', 'london', 'rome', 'paris'] });
    expect(trip.status).toBe(201);
    const ids = Object.fromEntries(trip.body.data.destinations.map((d: { cityId: string; id: string }) => [d.cityId, d.id]));
    const res = await request(app).get(`/api/v1/trips/${trip.body.data.id}/route-suggestion`).set(authed(token));
    expect(res.status).toBe(200);
    expect(res.body.data.method).toBe('exact');
    expect(res.body.data.current.order).toEqual([ids.istanbul, ids.london, ids.rome, ids.paris]);
    expect(res.body.data.suggested.order).toEqual([ids.istanbul, ids.rome, ids.paris, ids.london]);
    expect(res.body.data.savingKm).toBeGreaterThan(0);
    // Applying it is a normal reorder; afterwards the route is already the best.
    await request(app).put(`/api/v1/trips/${trip.body.data.id}/destinations/order`).set(authed(token)).send({ destinationIds: res.body.data.suggested.order });
    const again = await request(app).get(`/api/v1/trips/${trip.body.data.id}/route-suggestion`).set(authed(token));
    expect(again.body.data.alreadyBest).toBe(true);
    const other = await register('someone.else@example.com');
    expect((await request(app).get(`/api/v1/trips/${trip.body.data.id}/route-suggestion`).set(authed(other))).status).toBe(404);
  });

  it('answers 503 for place search when no Geoapify key is configured', async () => {
    const res = await request(app).get('/api/v1/places/search?q=galata&near=istanbul').set(authed(token));
    expect(res.status).toBe(503);
    expect(res.body.code).toBe('SERVICE_NOT_CONFIGURED');
  });
});
