/**
 * Opt-in HTTP integration suite (npm run test:db, local disposable DB only) for Triply AI's
 * writes: saving a generated itinerary as a trip (once, even when repeated) and applying chat
 * proposals against real row locks, so concurrent edits are detected instead of overwritten.
 * The model and the place search are faked; everything else is real.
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

const place = (id: string, name: string, latitude: number, longitude: number) => ({
  id,
  name,
  localName: null,
  category: 'attraction',
  description: null,
  address: null,
  latitude,
  longitude,
  distance: 100,
  source: { provider: 'openstreetmap', attribution: '© OpenStreetMap contributors' },
});
// İstanbul P1-P3 (sights search); the food search finds nothing.
vi.mock('../../src/services/places.service.js', () => ({
  getDestinationPlaces: vi.fn(async (_slug: string, query: { categories: string[] }) => ({
    places: query.categories.includes('museum')
      ? [place('a', 'Hagia Sophia', 41.0086, 28.9802), place('b', 'Topkapı Palace', 41.0115, 28.9834), place('c', 'Galata Tower', 41.0256, 28.9742)]
      : [],
    meta: {},
  })),
}));

const { app } = await import('../../src/app.js');
const { setAiProviderForTests, parseStructured } = await import('../../src/integrations/anthropic/anthropic.client.js');

let nextAnswer: unknown;
setAiProviderForTests({
  generateStructured: async (req: { schema: Parameters<typeof parseStructured>[0] }) => parseStructured(req.schema, JSON.stringify(nextAnswer)),
} as never);

const client = new pg.Client({ connectionString });
const dir = new URL('../../prisma/seed-data/', import.meta.url);
const fullSeed = loadCatalogSeed(fileURLToPath(new URL('countries.json', dir)), fileURLToPath(new URL('cities.json', dir)));
const seed = { countries: fullSeed.countries, cities: fullSeed.cities.filter((city) => city.isFeatured) };

const BROWSER = { Origin: 'http://localhost:5173', 'X-Requested-With': 'XMLHttpRequest' };
const authed = (token: string) => ({ Authorization: `Bearer ${token}` });

async function register(email: string): Promise<string> {
  const res = await request(app).post('/api/v1/auth/register').set(BROWSER).send({ email, password: 'correct horse battery', displayName: 'Traveller' });
  expect(res.status).toBe(201);
  return res.body.data.accessToken;
}

const positionsOf = async (tripId: string, day: number) =>
  (await client.query<{ name: string; position: number }>(
    'SELECT name, position FROM trip_stops WHERE trip_id = $1 AND day_number = $2 ORDER BY position',
    [tripId, day],
  )).rows;

describe('Triply AI writes against PostgreSQL', () => {
  let token: string;

  beforeAll(async () => {
    await client.connect();
    const { rows } = await client.query<{ n: string }>('SELECT (SELECT count(*) FROM users) + (SELECT count(*) FROM cities) AS n');
    if (Number(rows[0]!.n) !== 0) throw new Error('The test database is not empty; use a fresh disposable database.');
    await applyCatalogSeed(client, seed);
    token = await register('ai.planner@example.com');
  });

  afterAll(async () => {
    setAiProviderForTests(null);
    await client.query('DELETE FROM trips');
    await client.query('DELETE FROM users');
    await client.query('DELETE FROM cities');
    await client.query('DELETE FROM countries');
    await client.end();
    await (await testPrisma).$disconnect();
  });

  it('saves a generated itinerary as one trip, even when the apply is sent twice at once', async () => {
    nextAnswer = {
      tripName: 'Istanbul classics',
      days: [
        { dayNumber: 1, citySlug: 'istanbul', theme: 'Old city', stops: [{ ref: 'P1', startTime: '09:00', note: 'Early.' }, { ref: 'P2', startTime: null, note: '' }] },
        { dayNumber: 2, citySlug: 'istanbul', theme: 'Galata', stops: [{ ref: 'P3', startTime: null, note: '' }] },
      ],
      notes: [],
    };
    const preview = await request(app)
      .post('/api/v1/ai/itineraries')
      .set(authed(token))
      .send({ cities: ['istanbul'], startDate: '2027-06-01', endDate: '2027-06-02' });
    expect(preview.status).toBe(200);
    expect(await client.query('SELECT 1 FROM trips')).toMatchObject({ rowCount: 0 });

    const url = `/api/v1/ai/itineraries/${preview.body.data.proposalId}/apply`;
    const [a, b] = await Promise.all([request(app).post(url).set(authed(token)).send({}), request(app).post(url).set(authed(token)).send({})]);
    expect([a.status, b.status]).toEqual([201, 201]);
    expect(a.body.data.id).toBe(b.body.data.id);
    expect((await client.query('SELECT id FROM trips')).rowCount).toBe(1);
    expect(await positionsOf(a.body.data.id, 1)).toEqual([
      { name: 'Hagia Sophia', position: 0 },
      { name: 'Topkapı Palace', position: 1 },
    ]);
  });

  it('applies one of two concurrent proposals and refuses the other as stale', async () => {
    const tripId = (await client.query<{ id: string }>('SELECT id FROM trips')).rows[0]!.id;
    const chat = async (operations: unknown[]) => {
      nextAnswer = { reply: 'ok', impractical: null, operations };
      const res = await request(app)
        .post(`/api/v1/trips/${tripId}/ai/chat`)
        .set(authed(token))
        .send({ messages: [{ role: 'user', content: 'Change it' }] });
      expect(res.status).toBe(200);
      return res.body.data.proposal.proposalId as string;
    };
    // S1 Hagia Sophia, S2 Topkapı (day 1), S3 Galata Tower (day 2).
    const first = await chat([{ type: 'move_stop', stop: 'S3', toDayNumber: 1, toPosition: 1 }]);
    const second = await chat([{ type: 'set_time', stop: 'S2', startTime: '14:00' }]);
    const apply = (id: string) => request(app).post(`/api/v1/trips/${tripId}/ai/proposals/${id}/apply`).set(authed(token)).send({});
    const results = await Promise.all([apply(first), apply(second)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(results.find((r) => r.status === 409)!.body.code).toBe('PROPOSAL_STALE');
    // Positions stay 0..n-1 on every day.
    for (const day of [1, 2]) {
      const rows = await positionsOf(tripId, day);
      expect(rows.map((row) => row.position)).toEqual(rows.map((_, index) => index));
    }
  });

  it('refuses a proposal after a manual edit of the trip', async () => {
    const tripId = (await client.query<{ id: string }>('SELECT id FROM trips')).rows[0]!.id;
    nextAnswer = { reply: 'ok', impractical: null, operations: [{ type: 'remove_stop', stop: 'S1' }] };
    const proposal = (
      await request(app).post(`/api/v1/trips/${tripId}/ai/chat`).set(authed(token)).send({ messages: [{ role: 'user', content: 'Drop the first stop' }] })
    ).body.data.proposal;
    const stops = (await client.query<{ id: string }>('SELECT id FROM trip_stops WHERE trip_id = $1 ORDER BY day_number, position', [tripId])).rows;
    const edit = await request(app).patch(`/api/v1/trips/${tripId}/stops/${stops[0]!.id}`).set(authed(token)).send({ startTime: '08:30' });
    expect(edit.status).toBe(200);
    const before = (await client.query('SELECT id FROM trip_stops WHERE trip_id = $1', [tripId])).rowCount;
    const res = await request(app)
      .post(`/api/v1/trips/${tripId}/ai/proposals/${proposal.proposalId}/apply`)
      .set(authed(token))
      .send({ confirmRemovals: true });
    expect(res.status).toBe(409);
    expect((await client.query('SELECT id FROM trip_stops WHERE trip_id = $1', [tripId])).rowCount).toBe(before);
  });

  it('replaces a saved trip\'s stops with a complete AI itinerary in one transaction', async () => {
    const tripId = (await client.query<{ id: string }>('SELECT id FROM trips')).rows[0]!.id;
    const oldIds = (await client.query<{ id: string }>('SELECT id FROM trip_stops WHERE trip_id = $1', [tripId])).rows.map((row) => row.id);
    expect(oldIds.length).toBeGreaterThan(0);
    nextAnswer = {
      tripName: 'Istanbul again',
      days: [
        { dayNumber: 1, citySlug: 'istanbul', theme: 'Domes', stops: [{ ref: 'P2', startTime: '09:00', note: 'Morning.' }, { ref: 'P1', startTime: '14:00', note: '' }] },
        { dayNumber: 2, citySlug: 'istanbul', theme: 'Views', stops: [{ ref: 'P3', startTime: '18:30', note: 'Sunset.' }] },
      ],
      notes: [],
    };
    const plan = await request(app).post(`/api/v1/trips/${tripId}/ai/itinerary`).set(authed(token)).send({ replace: true });
    expect(plan.status).toBe(200);
    const { proposal } = plan.body.data;
    expect(proposal.removals).toHaveLength(oldIds.length);
    // Generating writes nothing.
    expect((await client.query('SELECT id FROM trip_stops WHERE trip_id = $1', [tripId])).rowCount).toBe(oldIds.length);

    const url = `/api/v1/trips/${tripId}/ai/proposals/${proposal.proposalId}/apply`;
    const refused = await request(app).post(url).set(authed(token)).send({});
    expect(refused.body.code).toBe('CONFIRMATION_REQUIRED');
    const saved = await request(app).post(url).set(authed(token)).send({ confirmRemovals: true });
    expect(saved.status).toBe(200);

    const rows = (
      await client.query<{ id: string; day_number: number; position: number; name: string; start_time: string | null; linked: boolean }>(
        `SELECT s.id, s.day_number, s.position, s.name, s.start_time, s.trip_destination_id IS NOT NULL AS linked
         FROM trip_stops s WHERE s.trip_id = $1 ORDER BY s.day_number, s.position`,
        [tripId],
      )
    ).rows;
    expect(rows.some((row) => oldIds.includes(row.id))).toBe(false);
    expect(rows.map((row) => [row.day_number, row.position, row.name, row.start_time, row.linked])).toEqual([
      [1, 0, 'Topkapı Palace', '09:00', true],
      [1, 1, 'Hagia Sophia', '14:00', true],
      [2, 0, 'Galata Tower', '18:30', true],
    ]);
  });
});
