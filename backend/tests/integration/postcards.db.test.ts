/**
 * Opt-in HTTP integration suite for postcards to past me (My World; npm run test:db, local
 * disposable DB only). Seeds all countries and the featured cities, and removes every row it
 * created afterwards.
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
const authed = (token: string) => ({ Authorization: `Bearer ${token}` });
/** A PNG signature and a few bytes: what the API checks (the file signature). */
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('postcard-photo')]);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('second-photo')]);

async function register(email: string): Promise<string> {
  const res = await request(app).post('/api/v1/auth/register').set(BROWSER).send({ email, password: 'correct horse battery', displayName: 'Traveller' });
  expect(res.status).toBe(201);
  return res.body.data.accessToken;
}

const count = async (sql: string) => Number((await client.query<{ n: string }>(sql)).rows[0]!.n);

async function cleanUp(): Promise<void> {
  await client.query('DELETE FROM country_postcards');
  await client.query('DELETE FROM country_visits');
  await client.query('DELETE FROM trip_destinations');
  await client.query('DELETE FROM trips');
  await client.query('DELETE FROM users');
  await client.query('DELETE FROM cities');
  await client.query('DELETE FROM countries');
}

describe('postcards to past me against PostgreSQL', () => {
  let alice: string;
  let bob: string;

  beforeAll(async () => {
    await client.connect();
    if ((await count('SELECT (SELECT count(*) FROM users) + (SELECT count(*) FROM cities) AS n')) !== 0) {
      throw new Error('The test database is not empty; use a fresh disposable database.');
    }
    await applyCatalogSeed(client, seed);
    alice = await register('alice.postcards@example.com');
    bob = await register('bob.postcards@example.com');
  });

  afterAll(async () => {
    await cleanUp();
    await client.end();
    await (await testPrisma).$disconnect();
  });

  it('needs a signed-in user', async () => {
    expect((await request(app).get('/api/v1/users/me/postcards')).status).toBe(401);
    expect((await request(app).put('/api/v1/users/me/postcards/BS').send({ note: 'Hi' })).status).toBe(401);
    expect((await request(app).get('/api/v1/users/me/postcards/BS/photo')).status).toBe(401);
  });

  it('is written only for a stamped country, and checks the note', async () => {
    const unstamped = await request(app).put('/api/v1/users/me/postcards/BS').set(authed(alice)).send({ note: 'Dear me' });
    expect(unstamped.status).toBe(409);
    expect((await request(app).put('/api/v1/users/me/postcards/XX').set(authed(alice)).send({ note: 'Dear me' })).status).toBe(404);
    expect((await request(app).put('/api/v1/users/me/postcards/1X').set(authed(alice)).send({ note: 'Dear me' })).status).toBe(404);

    await request(app).put('/api/v1/users/me/passport/BS').set(authed(alice));
    for (const body of [{}, { note: '' }, { note: '   \n ' }, { note: 'a'.repeat(281) }, { note: 'Hi', extra: true }, { note: 42 }]) {
      expect((await request(app).put('/api/v1/users/me/postcards/BS').set(authed(alice)).send(body)).status).toBe(400);
    }
    // 280 characters as a person counts them: 280 emoji are 560 UTF-16 units.
    const emoji = await request(app).put('/api/v1/users/me/postcards/BS').set(authed(alice)).send({ note: '🌴'.repeat(280) });
    expect(emoji.status).toBe(201);
    expect([...emoji.body.data.note]).toHaveLength(280);
  });

  it('keeps one postcard per country and rewrites it', async () => {
    const rewritten = await request(app).put('/api/v1/users/me/postcards/bs').set(authed(alice)).send({ note: 'Pack the reef shoes.\nTrust me.' });
    expect(rewritten.status).toBe(200);
    expect(rewritten.body.data).toEqual({
      countryCode: 'BS',
      note: 'Pack the reef shoes.\nTrust me.',
      hasPhoto: false,
      updatedAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/),
    });
    const list = await request(app).get('/api/v1/users/me/postcards').set(authed(alice));
    expect(list.status).toBe(200);
    expect(list.body.data).toEqual([rewritten.body.data]);
    expect(await count('SELECT count(*) AS n FROM country_postcards')).toBe(1);
  });

  it('attaches, serves, replaces and removes a photo', async () => {
    const added = await request(app).post('/api/v1/users/me/postcards/BS/photo').set(authed(alice)).set('Content-Type', 'image/png').send(PNG);
    expect(added.status).toBe(200);
    expect(added.body.data).toMatchObject({ countryCode: 'BS', hasPhoto: true, note: 'Pack the reef shoes.\nTrust me.' });

    const photo = await request(app).get('/api/v1/users/me/postcards/BS/photo').set(authed(alice)).buffer(true).parse((res, done) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('end', () => done(null, Buffer.concat(chunks)));
    });
    expect(photo.status).toBe(200);
    expect(photo.headers['content-type']).toBe('image/png');
    expect(photo.headers['cache-control']).toBe('private, no-store');
    expect(Buffer.compare(photo.body as Buffer, PNG)).toBe(0);

    // The type comes from the file, not the header; other types and big files are refused.
    expect((await request(app).post('/api/v1/users/me/postcards/BS/photo').set(authed(alice)).set('Content-Type', 'image/png').send(Buffer.from('GIF89a-not-a-png'))).status).toBe(415);
    expect((await request(app).post('/api/v1/users/me/postcards/BS/photo').set(authed(alice)).set('Content-Type', 'text/plain').send('hello')).status).toBe(415);
    const big = Buffer.concat([PNG, Buffer.alloc(3 * 1024 * 1024)]);
    expect((await request(app).post('/api/v1/users/me/postcards/BS/photo').set(authed(alice)).set('Content-Type', 'image/png').send(big)).status).toBe(413);

    const replaced = await request(app).post('/api/v1/users/me/postcards/BS/photo').set(authed(alice)).set('Content-Type', 'image/jpeg').send(JPEG);
    expect(replaced.status).toBe(200);
    expect((await client.query('SELECT photo_content_type, photo_byte_size FROM country_postcards')).rows).toEqual([
      { photo_content_type: 'image/jpeg', photo_byte_size: JPEG.length },
    ]);

    const removed = await request(app).delete('/api/v1/users/me/postcards/BS/photo').set(authed(alice));
    expect(removed.status).toBe(200);
    expect(removed.body.data).toMatchObject({ hasPhoto: false, note: 'Pack the reef shoes.\nTrust me.' });
    expect((await request(app).get('/api/v1/users/me/postcards/BS/photo').set(authed(alice))).status).toBe(404);
    expect((await request(app).delete('/api/v1/users/me/postcards/BS/photo').set(authed(alice))).status).toBe(200);
    // A photo needs a postcard first.
    await request(app).put('/api/v1/users/me/passport/AT').set(authed(alice));
    expect((await request(app).post('/api/v1/users/me/postcards/AT/photo').set(authed(alice)).set('Content-Type', 'image/png').send(PNG)).status).toBe(404);
  });

  it("keeps each user's postcards private", async () => {
    await request(app).post('/api/v1/users/me/postcards/BS/photo').set(authed(alice)).set('Content-Type', 'image/png').send(PNG);
    expect((await request(app).get('/api/v1/users/me/postcards').set(authed(bob))).body.data).toEqual([]);
    expect((await request(app).get('/api/v1/users/me/postcards/BS/photo').set(authed(bob))).status).toBe(404);
    expect((await request(app).delete('/api/v1/users/me/postcards/BS/photo').set(authed(bob))).status).toBe(404);
    // Bob's own postcard for the same country is a different one.
    await request(app).put('/api/v1/users/me/passport/BS').set(authed(bob));
    expect((await request(app).put('/api/v1/users/me/postcards/BS').set(authed(bob)).send({ note: 'Bob here' })).status).toBe(201);
    const alices = await request(app).get('/api/v1/users/me/postcards').set(authed(alice));
    expect(alices.body.data).toEqual([expect.objectContaining({ countryCode: 'BS', note: 'Pack the reef shoes.\nTrust me.', hasPhoto: true })]);
  });

  it('accepts a country stamped by a finished trip', async () => {
    const past = await request(app)
      .post('/api/v1/trips')
      .set(authed(bob))
      .send({ name: 'Rome', startDate: '2025-05-01', endDate: '2025-05-06', cityIds: ['rome'] });
    expect(past.status).toBe(201);
    const written = await request(app).put('/api/v1/users/me/postcards/IT').set(authed(bob)).send({ note: 'Book the Vatican early.' });
    expect(written.status).toBe(201);
    expect(await count(`SELECT count(*) AS n FROM country_visits WHERE country_code = 'IT'`)).toBe(0);
  });

  it('hides a postcard while its stamp is removed and shows it again', async () => {
    expect((await request(app).delete('/api/v1/users/me/passport/BS').set(authed(alice))).status).toBe(204);
    expect((await request(app).get('/api/v1/users/me/postcards').set(authed(alice))).body.data).toEqual([]);
    expect((await request(app).get('/api/v1/users/me/postcards/BS/photo').set(authed(alice))).status).toBe(404);
    expect((await request(app).put('/api/v1/users/me/postcards/BS').set(authed(alice)).send({ note: 'x' })).status).toBe(409);
    await request(app).put('/api/v1/users/me/passport/BS').set(authed(alice));
    const back = await request(app).get('/api/v1/users/me/postcards').set(authed(alice));
    expect(back.body.data).toEqual([expect.objectContaining({ countryCode: 'BS', note: 'Pack the reef shoes.\nTrust me.', hasPhoto: true })]);
  });

  it('enforces the CHECK constraints without the API, and goes with its user', async () => {
    const { rows } = await client.query<{ id: string }>(`SELECT id FROM users WHERE email = 'alice.postcards@example.com'`);
    const id = rows[0]!.id;
    await expect(client.query(`INSERT INTO country_postcards (user_id, country_code, note) VALUES ($1, 'FR', ' ')`, [id])).rejects.toThrow(/country_postcards_note_valid/);
    await expect(client.query(`INSERT INTO country_postcards (user_id, country_code, note) VALUES ($1, 'FR', repeat('a', 281))`, [id])).rejects.toThrow(/country_postcards_note_valid/);
    await expect(
      client.query(`INSERT INTO country_postcards (user_id, country_code, note, photo_data) VALUES ($1, 'FR', 'x', '\\x00')`, [id]),
    ).rejects.toThrow(/country_postcards_photo_complete/);
    await expect(
      client.query(
        `INSERT INTO country_postcards (user_id, country_code, note, photo_content_type, photo_byte_size, photo_data) VALUES ($1, 'FR', 'x', 'image/gif', 1, '\\x00')`,
        [id],
      ),
    ).rejects.toThrow(/country_postcards_photo_content_type_valid/);
    await expect(
      client.query(
        `INSERT INTO country_postcards (user_id, country_code, note, photo_content_type, photo_byte_size, photo_data) VALUES ($1, 'FR', 'x', 'image/png', 5, '\\x00')`,
        [id],
      ),
    ).rejects.toThrow(/country_postcards_photo_byte_size_valid/);
    await expect(client.query(`DELETE FROM countries WHERE code = 'BS'`)).rejects.toThrow(/foreign key/i);

    await client.query(`DELETE FROM users WHERE id = $1`, [id]);
    expect(await count(`SELECT count(*) AS n FROM country_postcards WHERE user_id = '${id}'`)).toBe(0);
    expect(await count('SELECT count(*) AS n FROM country_postcards')).toBe(2);
  });
});
