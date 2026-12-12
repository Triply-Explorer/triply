/**
 * Opt-in HTTP integration suite for authentication, profiles and favorites
 * (npm run test:db, local disposable DB only). Real Argon2id hashing, real SQL.
 * Seeds the 12 featured cities and removes every row it created afterwards.
 */
import { fileURLToPath } from 'node:url';
import { SignJWT } from 'jose';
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

interface Session {
  accessToken: string;
  cookie: string;
  body: request.Response['body'];
}

function refreshCookieOf(res: request.Response): string {
  const header = ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((c) => c.startsWith('triply_refresh='));
  expect(header).toBeDefined();
  return header!.split(';')[0]!;
}

async function register(email: string, displayName = 'Traveller'): Promise<Session> {
  const res = await request(app).post('/api/v1/auth/register').set(BROWSER).send({ email, password: PASSWORD, displayName });
  expect(res.status).toBe(201);
  return { accessToken: res.body.data.accessToken, cookie: refreshCookieOf(res), body: res.body };
}

async function login(email: string, password = PASSWORD): Promise<Session> {
  const res = await request(app).post('/api/v1/auth/login').set(BROWSER).send({ email, password });
  expect(res.status).toBe(200);
  return { accessToken: res.body.data.accessToken, cookie: refreshCookieOf(res), body: res.body };
}

const refresh = (cookie: string) => request(app).post('/api/v1/auth/refresh').set(BROWSER).set('Cookie', cookie);
const authed = (token: string) => ({ Authorization: `Bearer ${token}` });
const me = (token: string) => request(app).get('/api/v1/users/me').set(authed(token));

async function cleanUp(): Promise<void> {
  await client.query('DELETE FROM favorites');
  await client.query('DELETE FROM users');
  await client.query('DELETE FROM cities');
  await client.query('DELETE FROM countries');
}

describe('authentication, profiles and favorites against PostgreSQL', () => {
  beforeAll(async () => {
    await client.connect();
    const { rows } = await client.query<{ n: string }>(
      'SELECT (SELECT count(*) FROM users) + (SELECT count(*) FROM cities) + (SELECT count(*) FROM countries) AS n',
    );
    if (Number(rows[0]!.n) !== 0) throw new Error('The test database is not empty; use a fresh disposable database.');
    await applyCatalogSeed(client, seed);
  });

  afterAll(async () => {
    await cleanUp();
    await client.end();
    await (await testPrisma).$disconnect();
  });

  describe('registration and login', () => {
    it('registers, sets the refresh cookie and never exposes secrets', async () => {
      const res = await request(app)
        .post('/api/v1/auth/register')
        .set(BROWSER)
        .send({ email: '  Ayse@Example.com ', password: PASSWORD, displayName: 'Ayşe' });
      expect(res.status).toBe(201);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.body.data).toMatchObject({ tokenType: 'Bearer', expiresIn: 900, user: { email: 'ayse@example.com', displayName: 'Ayşe' } });
      expect(Object.keys(res.body.data.user).sort()).toEqual(
        ['avatarUrl', 'bio', 'createdAt', 'displayName', 'email', 'homeCountryCode', 'id', 'preferredCurrency', 'updatedAt'].sort(),
      );
      const setCookie = ([] as string[]).concat(res.headers['set-cookie'] ?? []).join(';');
      expect(setCookie).toMatch(/triply_refresh=[A-Za-z0-9_-]{43}; Max-Age=2592000; Path=\/api\/v1\/auth; Expires=[^;]+; HttpOnly; SameSite=Lax/);
      const token = refreshCookieOf(res).split('=')[1]!;
      const text = JSON.stringify(res.body);
      expect(text).not.toContain(token);
      expect(text).not.toMatch(/argon2|passwordHash|password/i);

      const { rows } = await client.query<{ password_hash: string; token_hash: string }>(
        'SELECT u.password_hash, t.token_hash FROM users u JOIN refresh_tokens t ON t.user_id = u.id WHERE u.email = $1',
        ['ayse@example.com'],
      );
      expect(rows).toHaveLength(1);
      expect(rows[0]!.password_hash).toMatch(/^\$argon2id\$/);
      expect(rows[0]!.token_hash).toMatch(/^[0-9a-f]{64}$/);
      expect(rows[0]!.token_hash).not.toBe(token);
    });

    it('refuses a second account for the same e-mail in any letter case', async () => {
      const res = await request(app)
        .post('/api/v1/auth/register')
        .set(BROWSER)
        .send({ email: 'AYSE@example.com', password: 'another password', displayName: 'Copy' });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('EMAIL_ALREADY_REGISTERED');
    });

    it('validates registration input', async () => {
      const res = await request(app).post('/api/v1/auth/register').set(BROWSER).send({ email: 'x@example.com', password: 'short', displayName: ' ' });
      expect(res.status).toBe(400);
      expect(res.body.details.map((d: { field: string }) => d.field).sort()).toEqual(['displayName', 'password']);
    });

    it('logs in with any e-mail case and rejects wrong credentials uniformly', async () => {
      const ok = await login('AYSE@EXAMPLE.COM');
      expect((await me(ok.accessToken)).body.data.email).toBe('ayse@example.com');
      for (const body of [
        { email: 'ayse@example.com', password: 'wrong password' },
        { email: 'nobody@example.com', password: PASSWORD },
      ]) {
        const res = await request(app).post('/api/v1/auth/login').set(BROWSER).send(body);
        expect(res.status).toBe(401);
        expect(res.body).toMatchObject({ code: 'INVALID_CREDENTIALS', message: 'Invalid e-mail or password' });
      }
    });

    it('rejects an expired access token', async () => {
      const { body } = await login('ayse@example.com');
      const expired = await new SignJWT({ ver: 0 })
        .setProtectedHeader({ alg: 'HS256' })
        .setSubject(body.data.user.id)
        .setIssuer('triply-api')
        .setAudience('triply-web')
        .setIssuedAt(Math.floor(Date.now() / 1000) - 3600)
        .setExpirationTime(Math.floor(Date.now() / 1000) - 60)
        .sign(new TextEncoder().encode(process.env['JWT_ACCESS_SECRET']));
      const res = await me(expired);
      expect(res.status).toBe(401);
      expect(res.body.code).toBe('UNAUTHENTICATED');
    });
  });

  describe('refresh tokens', () => {
    it('rotates on every use and detects reuse of a rotated token', async () => {
      const first = await register('rotation@example.com');
      const second = await refresh(first.cookie);
      expect(second.status).toBe(200);
      const secondCookie = refreshCookieOf(second);
      expect(secondCookie).not.toBe(first.cookie);
      expect((await me(second.body.data.accessToken)).status).toBe(200);

      const third = await refresh(secondCookie);
      expect(third.status).toBe(200);
      const thirdCookie = refreshCookieOf(third);

      // An attacker replays the first token: the whole family is revoked.
      const replay = await refresh(first.cookie);
      expect(replay.status).toBe(401);
      expect(replay.headers['set-cookie']?.[0]).toMatch(/^triply_refresh=;/);
      expect((await refresh(thirdCookie)).status).toBe(401);

      const { rows } = await client.query<{ open: string; total: string }>(
        `SELECT count(*) FILTER (WHERE revoked_at IS NULL) AS open, count(*) AS total
         FROM refresh_tokens t JOIN users u ON u.id = t.user_id WHERE u.email = 'rotation@example.com'`,
      );
      expect(rows[0]).toEqual({ open: '0', total: '3' });
    });

    it('lets only one of two concurrent refreshes with the same token succeed', async () => {
      const session = await register('race@example.com');
      const results = await Promise.all([refresh(session.cookie), refresh(session.cookie)]);
      expect(results.map((r) => r.status).sort()).toEqual([200, 401]);
    });

    it('rejects missing, malformed, unknown and expired refresh tokens', async () => {
      expect((await request(app).post('/api/v1/auth/refresh').set(BROWSER)).status).toBe(401);
      expect((await refresh('triply_refresh=not-a-token')).status).toBe(401);
      expect((await refresh(`triply_refresh=${'A'.repeat(43)}`)).status).toBe(401);
      const session = await register('expired@example.com');
      await client.query(
        `UPDATE refresh_tokens SET created_at = now() - interval '40 days', expires_at = now() - interval '1 day'
         WHERE user_id = (SELECT id FROM users WHERE email = 'expired@example.com')`,
      );
      expect((await refresh(session.cookie)).status).toBe(401);
    });

    it('needs the CSRF checks for cookie-based requests', async () => {
      const session = await register('csrf@example.com');
      const res = await request(app).post('/api/v1/auth/refresh').set('Cookie', session.cookie).set('Origin', 'https://evil.example');
      expect(res.status).toBe(403);
      expect((await refresh(session.cookie)).status).toBe(200);
    });
  });

  describe('logout', () => {
    it('ends the current session and is idempotent', async () => {
      await register('logout@example.com');
      const a = await login('logout@example.com');
      const b = await login('logout@example.com');
      const res = await request(app).post('/api/v1/auth/logout').set(BROWSER).set('Cookie', a.cookie);
      expect(res.status).toBe(204);
      expect(res.headers['set-cookie']?.[0]).toMatch(/^triply_refresh=;.*Expires=Thu, 01 Jan 1970/);
      expect((await refresh(a.cookie)).status).toBe(401);
      expect((await refresh(b.cookie)).status).toBe(200);
      expect((await request(app).post('/api/v1/auth/logout').set(BROWSER).set('Cookie', a.cookie)).status).toBe(204);
      expect((await request(app).post('/api/v1/auth/logout').set(BROWSER)).status).toBe(204);
    });

    it('logout-all ends every session and every access token', async () => {
      await register('all@example.com');
      const a = await login('all@example.com');
      const b = await login('all@example.com');
      expect((await request(app).post('/api/v1/auth/logout-all').set(BROWSER)).status).toBe(401);
      const res = await request(app).post('/api/v1/auth/logout-all').set(BROWSER).set(authed(a.accessToken));
      expect(res.status).toBe(204);
      expect((await refresh(a.cookie)).status).toBe(401);
      expect((await refresh(b.cookie)).status).toBe(401);
      expect((await me(a.accessToken)).status).toBe(401);
      expect((await me(b.accessToken)).status).toBe(401);
      expect((await me((await login('all@example.com')).accessToken)).status).toBe(200);
    });
  });

  describe('profile', () => {
    it('reads and updates the own profile', async () => {
      const session = await register('profile@example.com', 'Before');
      const res = await request(app).patch('/api/v1/users/me').set(authed(session.accessToken)).send({
        displayName: 'After',
        avatarUrl: 'https://images.example.com/me.png',
        bio: 'Loves maps.',
        homeCountryCode: 'tr',
        preferredCurrency: 'eur',
      });
      expect(res.status).toBe(200);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.body.data).toMatchObject({
        displayName: 'After',
        avatarUrl: 'https://images.example.com/me.png',
        bio: 'Loves maps.',
        homeCountryCode: 'TR',
        preferredCurrency: 'EUR',
        email: 'profile@example.com',
      });
      expect(res.body.data.updatedAt > session.body.data.user.updatedAt).toBe(true);

      const cleared = await request(app).patch('/api/v1/users/me').set(authed(session.accessToken)).send({ bio: '', avatarUrl: null });
      expect(cleared.body.data).toMatchObject({ bio: null, avatarUrl: null, homeCountryCode: 'TR' });
      expect((await me(session.accessToken)).body.data.displayName).toBe('After');
    });

    it('rejects invalid profile changes', async () => {
      const { accessToken } = await register('invalid-profile@example.com');
      for (const body of [{ homeCountryCode: 'XX' }, { avatarUrl: 'http://example.com/a.png' }, { email: 'x@y.z' }, {}]) {
        const res = await request(app).patch('/api/v1/users/me').set(authed(accessToken)).send(body);
        expect(res.status, JSON.stringify(body)).toBe(400);
        expect(res.body.code).toBe('VALIDATION_ERROR');
      }
    });

    it('changes the password only with the current one and ends all sessions', async () => {
      const session = await register('password@example.com');
      const wrong = await request(app)
        .patch('/api/v1/users/me/password')
        .set(authed(session.accessToken))
        .send({ currentPassword: 'not my password', newPassword: 'brand new secret' });
      expect(wrong.status).toBe(400);
      expect(wrong.body.details).toEqual([{ field: 'currentPassword', message: 'Current password is incorrect' }]);

      const ok = await request(app)
        .patch('/api/v1/users/me/password')
        .set(authed(session.accessToken))
        .send({ currentPassword: PASSWORD, newPassword: 'brand new secret' });
      expect(ok.status).toBe(204);
      expect((await me(session.accessToken)).status).toBe(401);
      expect((await refresh(session.cookie)).status).toBe(401);
      expect((await request(app).post('/api/v1/auth/login').set(BROWSER).send({ email: 'password@example.com', password: PASSWORD })).status).toBe(401);
      expect((await login('password@example.com', 'brand new secret')).accessToken).toBeTruthy();
    });
  });

  describe('favorites', () => {
    it('adds idempotently, lists as Destination objects with pagination, removes idempotently', async () => {
      const { accessToken } = await register('fav@example.com');
      const auth = authed(accessToken);
      const added = await request(app).put('/api/v1/favorites/izmir').set(auth);
      expect(added.status).toBe(201);
      expect(added.body.data).toEqual({
        id: 'izmir',
        name: 'Izmir',
        country: 'Türkiye',
        countryCode: 'TR',
        continent: 'Asia',
        latitude: expect.any(Number),
        longitude: expect.any(Number),
        description: expect.any(String),
      });
      const again = await request(app).put('/api/v1/favorites/izmir').set(auth);
      expect(again.status).toBe(200);
      expect((await request(app).put('/api/v1/favorites/paris').set(auth)).status).toBe(201);
      const { rows } = await client.query("SELECT count(*)::int AS n FROM favorites f JOIN users u ON u.id = f.user_id WHERE u.email = 'fav@example.com'");
      expect(rows[0].n).toBe(2);

      const page1 = await request(app).get('/api/v1/favorites?limit=1').set(auth);
      expect(page1.status).toBe(200);
      expect(page1.headers['cache-control']).toBe('no-store');
      expect(page1.body.meta).toEqual({ page: 1, limit: 1, total: 2, totalPages: 2 });
      expect(page1.body.data.map((d: { id: string }) => d.id)).toEqual(['paris']);
      const page2 = await request(app).get('/api/v1/favorites?limit=1&page=2').set(auth);
      expect(page2.body.data.map((d: { id: string }) => d.id)).toEqual(['izmir']);
      expect((await request(app).get('/api/v1/favorites?limit=0').set(auth)).status).toBe(400);

      expect((await request(app).delete('/api/v1/favorites/izmir').set(auth)).status).toBe(204);
      expect((await request(app).delete('/api/v1/favorites/izmir').set(auth)).status).toBe(204);
      expect((await request(app).get('/api/v1/favorites').set(auth)).body.data.map((d: { id: string }) => d.id)).toEqual(['paris']);
    });

    it('answers 404 for unknown destinations', async () => {
      const { accessToken } = await register('fav404@example.com');
      for (const slug of ['atlantis', 'Not_A_Slug']) {
        const res = await request(app).put(`/api/v1/favorites/${slug}`).set(authed(accessToken));
        expect(res.status).toBe(404);
        expect(res.body.code).toBe('DESTINATION_NOT_FOUND');
      }
    });

    it("isolates users: nobody sees or removes another user's favorites", async () => {
      const alice = await register('alice@example.com');
      const bob = await register('bob@example.com');
      await request(app).put('/api/v1/favorites/tokyo').set(authed(alice.accessToken));
      expect((await request(app).get('/api/v1/favorites').set(authed(bob.accessToken))).body.data).toEqual([]);
      expect((await request(app).delete('/api/v1/favorites/tokyo').set(authed(bob.accessToken))).status).toBe(204);
      expect((await request(app).put('/api/v1/favorites/tokyo').set(authed(bob.accessToken))).status).toBe(201);
      const aliceList = await request(app).get('/api/v1/favorites').set(authed(alice.accessToken));
      expect(aliceList.body.data.map((d: { id: string }) => d.id)).toEqual(['tokyo']);
      expect(aliceList.body.meta.total).toBe(1);
    });

    it('requires authentication while the catalog stays public', async () => {
      expect((await request(app).get('/api/v1/favorites')).status).toBe(401);
      expect((await request(app).put('/api/v1/favorites/izmir')).status).toBe(401);
      expect((await request(app).get('/api/v1/destinations/izmir')).status).toBe(200);
      expect((await request(app).get('/api/v1/destinations?featured=true')).body.meta.total).toBe(12);
    });

    it('removes a deleted user\u2019s sessions and favorites with the account', async () => {
      const session = await register('deleted@example.com');
      await request(app).put('/api/v1/favorites/rome').set(authed(session.accessToken));
      await client.query("DELETE FROM users WHERE email = 'deleted@example.com'");
      expect((await me(session.accessToken)).status).toBe(401);
      expect((await refresh(session.cookie)).status).toBe(401);
      const { rows } = await client.query(
        "SELECT (SELECT count(*) FROM favorites f JOIN cities c ON c.id = f.city_id WHERE c.slug = 'rome')::int AS favorites",
      );
      expect(rows[0].favorites).toBe(0);
    });
  });

  describe('database protection', () => {
    it('enables row level security on the personal tables', async () => {
      const { rows } = await client.query<{ relname: string; relrowsecurity: boolean }>(
        "SELECT relname, relrowsecurity FROM pg_class WHERE relname IN ('users', 'refresh_tokens', 'favorites') ORDER BY relname",
      );
      expect(rows.every((row) => row.relrowsecurity)).toBe(true);
      expect(rows).toHaveLength(3);
    });

    it('grants nothing on personal tables to anon/authenticated (when those roles exist)', async () => {
      const { rows } = await client.query<{ role: string; table: string; any: boolean }>(
        `SELECT r.rolname AS role, t AS table,
                has_table_privilege(r.rolname, t, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') AS any
         FROM pg_roles r CROSS JOIN unnest(ARRAY['users', 'refresh_tokens', 'favorites']) AS t
         WHERE r.rolname IN ('anon', 'authenticated')`,
      );
      expect(rows.filter((row) => row.any)).toEqual([]);
    });

    it('enforces the CHECK constraints', async () => {
      await expect(
        client.query("INSERT INTO users (email, password_hash, display_name) VALUES ('UPPER@example.com', '$argon2id$x', 'X')"),
      ).rejects.toThrow(/users_email_normalized/);
      await expect(
        client.query("INSERT INTO users (email, password_hash, display_name) VALUES ('plain@example.com', 'plaintext', 'X')"),
      ).rejects.toThrow(/users_password_hash_argon2id/);
      await expect(
        client.query("INSERT INTO favorites (user_id) SELECT id FROM users LIMIT 1"),
      ).rejects.toThrow(/favorites_exactly_one_target/);
    });
  });
});
