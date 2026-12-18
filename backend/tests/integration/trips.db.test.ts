/**
 * Opt-in HTTP integration suite for trips (npm run test:db, local disposable DB only).
 * Covers the acceptance scenarios of the trip API: CRUD with persistence, validation without
 * partial writes, isolation between two accounts, concurrent adds and delete rules.
 * Seeds the 12 featured cities and removes every row it created afterwards.
 */
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { applyCatalogSeed } from '../../src/seed/catalogSeed.js';
import { loadCatalogSeed } from '../../src/seed/catalogSeedData.js';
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

const BROWSER = { Origin: 'http://localhost:5173', 'X-Requested-With': 'XMLHttpRequest' };
const PASSWORD = 'correct horse battery';
const UNKNOWN_UUID = '00000000-0000-4000-8000-000000000000';

async function register(email: string): Promise<string> {
  const res = await request(app).post('/api/v1/auth/register').set(BROWSER).send({ email, password: PASSWORD, displayName: 'Traveller' });
  expect(res.status).toBe(201);
  return res.body.data.accessToken;
}

async function login(email: string): Promise<string> {
  const res = await request(app).post('/api/v1/auth/login').set(BROWSER).send({ email, password: PASSWORD });
  expect(res.status).toBe(200);
  return res.body.data.accessToken;
}

const authed = (token: string) => ({ Authorization: `Bearer ${token}` });
const count = async (sql: string, params: unknown[] = []) => Number((await client.query<{ n: string }>(sql, params)).rows[0]!.n);

async function cleanUp(): Promise<void> {
  await client.query('DELETE FROM trip_destinations');
  await client.query('DELETE FROM trips');
  await client.query('DELETE FROM favorites');
  await client.query('DELETE FROM users');
  await client.query('DELETE FROM cities');
  await client.query('DELETE FROM countries');
}

describe('trips against PostgreSQL', () => {
  let alice: string;
  let bob: string;

  beforeAll(async () => {
    await client.connect();
    const { rows } = await client.query<{ n: string }>(
      'SELECT (SELECT count(*) FROM users) + (SELECT count(*) FROM cities) + (SELECT count(*) FROM trips) AS n',
    );
    if (Number(rows[0]!.n) !== 0) throw new Error('The test database is not empty; use a fresh disposable database.');
    await applyCatalogSeed(client, seed);
    alice = await register('alice.trips@example.com');
    bob = await register('bob.trips@example.com');
  });

  afterAll(async () => {
    await cleanUp();
    await client.end();
    await (await testPrisma).$disconnect();
  });

  describe('my trips: create, read, update with persistence', () => {
    let tripId: string;

    it('starts with an empty list', async () => {
      const res = await request(app).get('/api/v1/trips').set(authed(alice));
      expect(res.status).toBe(200);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.body).toEqual({ success: true, data: [], meta: { page: 1, limit: 20, total: 0, totalPages: 0 } });
    });

    it('creates a trip with its cities in the given order', async () => {
      const res = await request(app)
        .post('/api/v1/trips')
        .set(authed(alice))
        .send({ name: '  Summer in Europe ', startDate: '2027-05-06', endDate: '2027-05-11', coverImageUrl: null, cityIds: ['rome', 'paris'] });
      expect(res.status).toBe(201);
      expect(res.body.message).toBe('Trip created');
      const trip = res.body.data;
      tripId = trip.id;
      expect(trip).toMatchObject({ name: 'Summer in Europe', startDate: '2027-05-06', endDate: '2027-05-11', coverImageUrl: null });
      expect(trip.id).toMatch(/^[0-9a-f-]{36}$/);
      expect(trip.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
      expect(trip.destinations.map((d: { cityId: string }) => d.cityId)).toEqual(['rome', 'paris']);
      expect(trip.destinations[1]).toMatchObject({ cityId: 'paris', name: 'Paris', country: 'France', countryCode: 'FR', continent: 'Europe', imageUrl: null });
      expect(trip.destinations[0].id).toMatch(/^[0-9a-f-]{36}$/);
    });

    it('returns the same trip by id', async () => {
      const res = await request(app).get(`/api/v1/trips/${tripId}`).set(authed(alice));
      expect(res.status).toBe(200);
      expect(res.body.data.destinations.map((d: { cityId: string }) => d.cityId)).toEqual(['rome', 'paris']);
    });

    it('renames the trip, keeps its cities, and the change survives a new login', async () => {
      const before = (await request(app).get(`/api/v1/trips/${tripId}`).set(authed(alice))).body.data;
      const res = await request(app).put(`/api/v1/trips/${tripId}`).set(authed(alice)).send({ name: 'Rome & Paris' });
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ name: 'Rome & Paris', startDate: '2027-05-06', endDate: '2027-05-11' });
      expect(res.body.data.destinations).toHaveLength(2);
      expect(res.body.data.updatedAt >= before.updatedAt).toBe(true);
      expect(res.body.data.createdAt).toBe(before.createdAt);

      const again = await login('alice.trips@example.com');
      const reread = await request(app).get(`/api/v1/trips/${tripId}`).set(authed(again));
      expect(reread.body.data.name).toBe('Rome & Paris');
    });

    it('updates dates and the cover, and PATCH works like PUT', async () => {
      const res = await request(app)
        .patch(`/api/v1/trips/${tripId}`)
        .set(authed(alice))
        .send({ startDate: '2027-05-07', coverImageUrl: 'https://images.example.com/rome.jpg' });
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ startDate: '2027-05-07', endDate: '2027-05-11', coverImageUrl: 'https://images.example.com/rome.jpg' });
      const cleared = await request(app).put(`/api/v1/trips/${tripId}`).set(authed(alice)).send({ coverImageUrl: '' });
      expect(cleared.body.data.coverImageUrl).toBeNull();
    });

    it('refuses a date that does not fit the stored other date', async () => {
      const res = await request(app).put(`/api/v1/trips/${tripId}`).set(authed(alice)).send({ endDate: '2027-05-01' });
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ code: 'VALIDATION_ERROR', details: [{ field: 'endDate', message: 'Must be on or after startDate' }] });
      const res2 = await request(app).put(`/api/v1/trips/${tripId}`).set(authed(alice)).send({ startDate: '2027-06-01' });
      expect(res2.body.details).toEqual([{ field: 'startDate', message: 'Must be on or before endDate' }]);
    });

    it('lists trips by start date, then id, and allows one-day trips', async () => {
      const early = await request(app).post('/api/v1/trips').set(authed(alice)).send({ name: 'Day in London', startDate: '2027-01-15', endDate: '2027-01-15' });
      expect(early.status).toBe(201);
      expect(early.body.data.destinations).toEqual([]);
      const res = await request(app).get('/api/v1/trips').set(authed(alice));
      expect(res.body.data.map((t: { name: string }) => t.name)).toEqual(['Day in London', 'Rome & Paris']);
      expect(res.body.meta.total).toBe(2);
      expect(res.body.data[1].destinations).toHaveLength(2);
    });
  });

  describe('validation without partial writes', () => {
    const valid = { name: 'Valid', startDate: '2027-03-01', endDate: '2027-03-05' };

    it.each([
      ['a whitespace-only name', { ...valid, name: '   ' }, 'name'],
      ['an impossible date', { ...valid, endDate: '2027-02-30' }, 'endDate'],
      ['a reversed range', { ...valid, startDate: '2027-03-10' }, 'endDate'],
      ['a non-https cover', { ...valid, coverImageUrl: 'http://example.com/a.jpg' }, 'coverImageUrl'],
      ['a malformed city id', { ...valid, cityIds: ['Paris!'] }, 'cityIds.0'],
      ['a user id in the body', { ...valid, userId: UNKNOWN_UUID }, '(root)'],
    ])('rejects %s with 400', async (_label, body, field) => {
      const before = await count('SELECT count(*) AS n FROM trips');
      const res = await request(app).post('/api/v1/trips').set(authed(alice)).send(body);
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('VALIDATION_ERROR');
      expect(res.body.details.map((d: { field: string }) => d.field)).toContain(field);
      expect(await count('SELECT count(*) AS n FROM trips')).toBe(before);
    });

    it('rejects an unknown city with 404 and leaves no trip or link behind', async () => {
      const trips = await count('SELECT count(*) AS n FROM trips');
      const links = await count('SELECT count(*) AS n FROM trip_destinations');
      const res = await request(app).post('/api/v1/trips').set(authed(alice)).send({ ...valid, cityIds: ['paris', 'atlantis'] });
      expect(res.status).toBe(404);
      expect(res.body.code).toBe('DESTINATION_NOT_FOUND');
      expect(await count('SELECT count(*) AS n FROM trips')).toBe(trips);
      expect(await count('SELECT count(*) AS n FROM trip_destinations')).toBe(links);
    });

    it('answers a malformed trip id with 400 and an unknown one with 404', async () => {
      expect((await request(app).get('/api/v1/trips/42').set(authed(alice))).status).toBe(400);
      const res = await request(app).get(`/api/v1/trips/${UNKNOWN_UUID}`).set(authed(alice));
      expect(res.status).toBe(404);
      expect(res.body.code).toBe('RESOURCE_NOT_FOUND');
    });

    it('never leaks database details in errors', async () => {
      const res = await request(app).post('/api/v1/trips').set(authed(alice)).set('Content-Type', 'application/json').send('{"name":');
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('MALFORMED_JSON');
      expect(JSON.stringify(res.body)).not.toMatch(/postgres|SELECT|127\.0\.0\.1/i);
    });
  });

  describe('add to trip and remove', () => {
    let tripId: string;
    let otherTripId: string;

    beforeAll(async () => {
      const trip = await request(app).post('/api/v1/trips').set(authed(alice)).send({ name: 'Asia', startDate: '2027-09-01', endDate: '2027-09-20', cityIds: ['tokyo'] });
      tripId = trip.body.data.id;
      const other = await request(app).post('/api/v1/trips').set(authed(alice)).send({ name: 'Other', startDate: '2027-10-01', endDate: '2027-10-02', cityIds: ['london'] });
      otherTripId = other.body.data.id;
    });

    it('adds a city and returns the link with the city summary', async () => {
      const before = (await request(app).get(`/api/v1/trips/${tripId}`).set(authed(alice))).body.data.updatedAt;
      const res = await request(app).post(`/api/v1/trips/${tripId}/destinations`).set(authed(alice)).send({ cityId: 'kyoto' });
      expect(res.status).toBe(201);
      expect(res.body.data).toMatchObject({ cityId: 'kyoto', name: 'Kyoto', country: 'Japan', countryCode: 'JP' });
      const trip = (await request(app).get(`/api/v1/trips/${tripId}`).set(authed(alice))).body.data;
      expect(trip.destinations.map((d: { cityId: string }) => d.cityId)).toEqual(['tokyo', 'kyoto']);
      expect(trip.updatedAt > before).toBe(true);
    });

    it('answers 409 when the city is already in the trip', async () => {
      const res = await request(app).post(`/api/v1/trips/${tripId}/destinations`).set(authed(alice)).send({ cityId: 'kyoto' });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('CONFLICT');
    });

    it('answers 404 for an unknown city and 400 for a malformed one', async () => {
      const unknown = await request(app).post(`/api/v1/trips/${tripId}/destinations`).set(authed(alice)).send({ cityId: 'atlantis' });
      expect(unknown.status).toBe(404);
      expect(unknown.body.code).toBe('DESTINATION_NOT_FOUND');
      const malformed = await request(app).post(`/api/v1/trips/${tripId}/destinations`).set(authed(alice)).send({ cityId: 42 });
      expect(malformed.status).toBe(400);
    });

    it('keeps exactly one row when the same city is added twice at the same time', async () => {
      const add = () => request(app).post(`/api/v1/trips/${tripId}/destinations`).set(authed(alice)).send({ cityId: 'istanbul' });
      const results = await Promise.all([add(), add(), add()]);
      expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409]);
      const rows = await count(
        `SELECT count(*) AS n FROM trip_destinations d JOIN cities c ON c.id = d.city_id WHERE d.trip_id = $1 AND c.slug = 'istanbul'`,
        [tripId],
      );
      expect(rows).toBe(1);
    });

    it('refuses to remove a link of another trip through this trip', async () => {
      const other = (await request(app).get(`/api/v1/trips/${otherTripId}`).set(authed(alice))).body.data;
      const londonLink = other.destinations[0].id;
      const res = await request(app).delete(`/api/v1/trips/${tripId}/destinations/${londonLink}`).set(authed(alice));
      expect(res.status).toBe(404);
      expect(res.body.code).toBe('RESOURCE_NOT_FOUND');
      expect(await count('SELECT count(*) AS n FROM trip_destinations WHERE id = $1', [londonLink])).toBe(1);
    });

    it('removes only the chosen city', async () => {
      const trip = (await request(app).get(`/api/v1/trips/${tripId}`).set(authed(alice))).body.data;
      const kyoto = trip.destinations.find((d: { cityId: string }) => d.cityId === 'kyoto');
      const res = await request(app).delete(`/api/v1/trips/${tripId}/destinations/${kyoto.id}`).set(authed(alice));
      expect(res.status).toBe(204);
      expect(res.text).toBe('');
      const after = (await request(app).get(`/api/v1/trips/${tripId}`).set(authed(alice))).body.data;
      expect(after.destinations.map((d: { cityId: string }) => d.cityId)).toEqual(['tokyo', 'istanbul']);
      expect(after.updatedAt >= trip.updatedAt).toBe(true);
      expect((await request(app).delete(`/api/v1/trips/${tripId}/destinations/${kyoto.id}`).set(authed(alice))).status).toBe(404);
    });
  });

  describe('isolation between accounts', () => {
    let tripId: string;
    let linkId: string;
    let snapshot: unknown;

    beforeAll(async () => {
      const res = await request(app).post('/api/v1/trips').set(authed(alice)).send({ name: 'Private', startDate: '2028-01-01', endDate: '2028-01-03', cityIds: ['izmir'] });
      tripId = res.body.data.id;
      linkId = res.body.data.destinations[0].id;
      snapshot = res.body.data;
    });

    it("does not show Alice's trips to Bob", async () => {
      const res = await request(app).get('/api/v1/trips').set(authed(bob));
      expect(res.body.data).toEqual([]);
      expect(res.body.meta.total).toBe(0);
    });

    it.each([
      ['read', (id: string) => request(app).get(`/api/v1/trips/${id}`)],
      ['update', (id: string) => request(app).put(`/api/v1/trips/${id}`).send({ name: 'Hijacked' })],
      ['delete', (id: string) => request(app).delete(`/api/v1/trips/${id}`)],
      ['add a city', (id: string) => request(app).post(`/api/v1/trips/${id}/destinations`).send({ cityId: 'paris' })],
      ['remove a city', (id: string) => request(app).delete(`/api/v1/trips/${id}/destinations/${linkId}`)],
    ])('answers 404 when Bob tries to %s', async (_label, call) => {
      const res = await call(tripId).set(authed(bob));
      expect(res.status).toBe(404);
      expect(res.body.code).toBe('RESOURCE_NOT_FOUND');
    });

    it("leaves Alice's trip unchanged", async () => {
      const res = await request(app).get(`/api/v1/trips/${tripId}`).set(authed(alice));
      const { days, ...trip } = res.body.data;
      expect(trip).toEqual(snapshot);
      expect(days.map((day: { date: string }) => day.date)).toEqual(['2028-01-01', '2028-01-02', '2028-01-03']);
    });
  });

  describe('deleting a trip', () => {
    it('removes the trip and its links but keeps cities, favorites and other trips', async () => {
      expect((await request(app).put('/api/v1/favorites/paris').set(authed(alice))).status).toBe(201);
      const created = await request(app).post('/api/v1/trips').set(authed(alice)).send({ name: 'To delete', startDate: '2029-01-01', endDate: '2029-01-02', cityIds: ['paris', 'rome'] });
      const tripId = created.body.data.id;
      const cities = await count('SELECT count(*) AS n FROM cities');
      const otherTrips = await count('SELECT count(*) AS n FROM trips WHERE id <> $1', [tripId]);
      const otherLinks = await count('SELECT count(*) AS n FROM trip_destinations WHERE trip_id <> $1', [tripId]);

      const res = await request(app).delete(`/api/v1/trips/${tripId}`).set(authed(alice));
      expect(res.status).toBe(204);
      expect(res.text).toBe('');

      expect(await count('SELECT count(*) AS n FROM trip_destinations WHERE trip_id = $1', [tripId])).toBe(0);
      expect(await count('SELECT count(*) AS n FROM cities')).toBe(cities);
      expect(await count('SELECT count(*) AS n FROM trips WHERE id <> $1', [tripId])).toBe(otherTrips);
      expect(await count('SELECT count(*) AS n FROM trip_destinations WHERE trip_id <> $1', [tripId])).toBe(otherLinks);
      const favorites = await request(app).get('/api/v1/favorites').set(authed(alice));
      expect(favorites.body.data.map((d: { id: string }) => d.id)).toEqual(['paris']);
      expect((await request(app).get(`/api/v1/trips/${tripId}`).set(authed(alice))).status).toBe(404);
      expect((await request(app).delete(`/api/v1/trips/${tripId}`).set(authed(alice))).status).toBe(404);
    });

    it('keeps the trip when a favorite of its city is removed', async () => {
      const created = await request(app).post('/api/v1/trips').set(authed(alice)).send({ name: 'Keep Paris', startDate: '2029-02-01', endDate: '2029-02-02', cityIds: ['paris'] });
      expect((await request(app).delete('/api/v1/favorites/paris').set(authed(alice))).status).toBe(204);
      const trip = await request(app).get(`/api/v1/trips/${created.body.data.id}`).set(authed(alice));
      expect(trip.body.data.destinations.map((d: { cityId: string }) => d.cityId)).toEqual(['paris']);
    });

    it('does not let a city that is part of a trip be deleted', async () => {
      await expect(client.query(`DELETE FROM cities WHERE slug = 'paris'`)).rejects.toThrow(/foreign key/i);
    });

    it('deletes the trips of a deleted user (same rule as favorites)', async () => {
      const carol = await register('carol.trips@example.com');
      await request(app).post('/api/v1/trips').set(authed(carol)).send({ name: 'Carol', startDate: '2029-03-01', endDate: '2029-03-02', cityIds: ['rome'] });
      await client.query(`DELETE FROM users WHERE email = 'carol.trips@example.com'`);
      expect(await count(`SELECT count(*) AS n FROM trips WHERE name = 'Carol'`)).toBe(0);
    });
  });

  it('enforces the CHECK constraints even without the API', async () => {
    const { rows } = await client.query<{ id: string }>(`SELECT id FROM users WHERE email = 'alice.trips@example.com'`);
    const userId = rows[0]!.id;
    const insert = (name: string, start: string, end: string, cover: string | null = null) =>
      client.query('INSERT INTO trips (user_id, name, start_date, end_date, cover_image_url) VALUES ($1, $2, $3, $4, $5)', [userId, name, start, end, cover]);
    await expect(insert('Backwards', '2027-05-11', '2027-05-06')).rejects.toThrow(/trips_date_range/);
    await expect(insert('   ', '2027-05-06', '2027-05-06')).rejects.toThrow(/trips_name_valid/);
    await expect(insert('x'.repeat(121), '2027-05-06', '2027-05-06')).rejects.toThrow(/trips_name_valid/);
    await expect(insert('Cover', '2027-05-06', '2027-05-06', 'http://example.com/a.jpg')).rejects.toThrow(/trips_cover_image_url_https/);
  });
});
