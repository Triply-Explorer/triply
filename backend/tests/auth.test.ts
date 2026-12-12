/**
 * Offline tests for authentication building blocks: tokens, passwords, cookies, CSRF,
 * rate limiting, validation and route protection. The database is mocked; the full flows
 * (rotation, reuse, logout, favorites isolation) run against PostgreSQL in
 * tests/integration/auth.db.test.ts.
 */
import express from 'express';
import { SignJWT } from 'jose';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const findUnique = vi.hoisted(() => vi.fn());
const queryRaw = vi.hoisted(() => vi.fn());
vi.mock('../src/config/database.js', () => ({
  prisma: { user: { findUnique }, $queryRaw: queryRaw },
  disconnectDatabase: vi.fn(),
}));

const { app } = await import('../src/app.js');
const { hashPassword, verifyPassword } = await import('../src/auth/password.js');
const { createRefreshToken, hashRefreshToken, isWellFormedRefreshToken, signAccessToken, verifyAccessToken } = await import(
  '../src/auth/tokens.js'
);
const { readRefreshCookie, setRefreshCookie } = await import('../src/auth/cookies.js');
const { createRateLimiter } = await import('../src/middleware/rateLimit.js');
const { errorHandler } = await import('../src/middleware/errorHandler.js');
const { changePasswordBodySchema, registerBodySchema, updateProfileBodySchema } = await import(
  '../src/validators/auth.validators.js'
);

const SECRET = new TextEncoder().encode(process.env['JWT_ACCESS_SECRET']);
const USER_ID = '6f1c2a4e-8b3d-4c5e-9f00-1a2b3c4d5e6f';
const ORIGIN = 'http://localhost:5173';
const craft = (claims: Record<string, unknown>, configure: (jwt: SignJWT) => SignJWT) =>
  configure(new SignJWT(claims).setProtectedHeader({ alg: 'HS256' })).sign(SECRET);

beforeEach(() => {
  findUnique.mockReset();
  queryRaw.mockReset();
});

describe('access tokens', () => {
  it('round-trips user id and token version', async () => {
    const token = await signAccessToken({ userId: USER_ID, tokenVersion: 3 });
    await expect(verifyAccessToken(token)).resolves.toEqual({ userId: USER_ID, tokenVersion: 3 });
  });

  it('rejects expired tokens with 401 UNAUTHENTICATED', async () => {
    const token = await craft({ ver: 0 }, (jwt) =>
      jwt.setSubject(USER_ID).setIssuer('triply-api').setAudience('triply-web').setIssuedAt(1_000).setExpirationTime(1_060),
    );
    await expect(verifyAccessToken(token)).rejects.toMatchObject({ statusCode: 401, code: 'UNAUTHENTICATED', message: 'Access token expired' });
  });

  it.each([
    ['wrong audience', (jwt: SignJWT) => jwt.setSubject(USER_ID).setIssuer('triply-api').setAudience('other').setExpirationTime('5m')],
    ['wrong issuer', (jwt: SignJWT) => jwt.setSubject(USER_ID).setIssuer('other').setAudience('triply-web').setExpirationTime('5m')],
    ['no expiry', (jwt: SignJWT) => jwt.setSubject(USER_ID).setIssuer('triply-api').setAudience('triply-web')],
    ['non-uuid subject', (jwt: SignJWT) => jwt.setSubject('admin').setIssuer('triply-api').setAudience('triply-web').setExpirationTime('5m')],
  ])('rejects a token with %s', async (_name, configure) => {
    const token = await craft({ ver: 0 }, configure);
    await expect(verifyAccessToken(token)).rejects.toMatchObject({ statusCode: 401, code: 'UNAUTHENTICATED' });
  });

  it('rejects tampered signatures and alg=none', async () => {
    const token = await signAccessToken({ userId: USER_ID, tokenVersion: 0 });
    const [header, payload] = token.split('.');
    await expect(verifyAccessToken(`${header}.${payload}.AAAA`)).rejects.toMatchObject({ statusCode: 401 });
    const none = `${Buffer.from('{"alg":"none"}').toString('base64url')}.${payload}.`;
    await expect(verifyAccessToken(none)).rejects.toMatchObject({ statusCode: 401 });
  });
});

describe('refresh tokens and passwords', () => {
  it('creates 256-bit tokens and stores only their SHA-256', () => {
    const { token, hash } = createRefreshToken();
    expect(isWellFormedRefreshToken(token)).toBe(true);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).toBe(hashRefreshToken(token));
    expect(hash).not.toContain(token);
    expect(createRefreshToken().token).not.toBe(token);
    expect(isWellFormedRefreshToken('short')).toBe(false);
  });

  it('hashes passwords with Argon2id and verifies them', async () => {
    const hash = await hashPassword('correct horse battery');
    expect(hash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    await expect(verifyPassword(hash, 'correct horse battery')).resolves.toBe(true);
    await expect(verifyPassword(hash, 'wrong password!')).resolves.toBe(false);
    await expect(verifyPassword('not-a-hash', 'x')).resolves.toBe(false);
  });
});

describe('refresh cookie', () => {
  it('is HttpOnly, path-scoped and SameSite=Lax (not Secure outside production)', async () => {
    const mini = express();
    mini.get('/', (_req, res) => {
      setRefreshCookie(res, 'abc');
      res.end();
    });
    const cookie = (await request(mini).get('/')).headers['set-cookie']![0]!;
    expect(cookie).toMatch(/^triply_refresh=abc;/);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/Path=\/api\/v1\/auth/);
    expect(cookie).toMatch(/SameSite=Lax/);
    expect(cookie).toMatch(/Max-Age=2592000/);
    expect(cookie).not.toMatch(/Secure/);
  });

  it('reads only its own cookie', () => {
    const req = { headers: { cookie: 'a=1; triply_refresh=xyz; b=2' } } as unknown as express.Request;
    expect(readRefreshCookie(req)).toBe('xyz');
    expect(readRefreshCookie({ headers: {} } as unknown as express.Request)).toBeUndefined();
  });
});

describe('CSRF protection on /auth', () => {
  const body = { email: 'a@example.com', password: 'whatever1' };

  it.each([
    ['no Origin', {}],
    ['a foreign Origin', { Origin: 'https://evil.example', 'X-Requested-With': 'XMLHttpRequest' }],
    ['no X-Requested-With', { Origin: ORIGIN }],
  ])('refuses %s with 403 FORBIDDEN', async (_name, headers) => {
    const res = await request(app).post('/api/v1/auth/login').set(headers).send(body);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('FORBIDDEN');
    expect(findUnique).not.toHaveBeenCalled();
  });

  it('accepts the frontend origin (Referer fallback too)', async () => {
    findUnique.mockResolvedValue(null);
    const res = await request(app)
      .post('/api/v1/auth/login')
      .set({ Referer: `${ORIGIN}/login`, 'X-Requested-With': 'XMLHttpRequest' })
      .send(body);
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('INVALID_CREDENTIALS');
  });

  it('answers refresh without a cookie with 401 and never reaches the database', async () => {
    const res = await request(app).post('/api/v1/auth/refresh').set({ Origin: ORIGIN, 'X-Requested-With': 'XMLHttpRequest' });
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('UNAUTHENTICATED');
    expect(queryRaw).not.toHaveBeenCalled();
  });
});

describe('route protection (guest mode)', () => {
  it.each([
    ['get', '/api/v1/users/me'],
    ['patch', '/api/v1/users/me'],
    ['patch', '/api/v1/users/me/password'],
    ['get', '/api/v1/favorites'],
    ['put', '/api/v1/favorites/izmir'],
    ['delete', '/api/v1/favorites/izmir'],
  ] as const)('%s %s requires a Bearer token', async (method, path) => {
    const res = await request(app)[method](path).set('Authorization', 'Basic abc');
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('UNAUTHENTICATED');
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('rejects a valid token whose version was bumped (password change, logout-all)', async () => {
    findUnique.mockResolvedValue({ tokenVersion: 1 });
    const token = await signAccessToken({ userId: USER_ID, tokenVersion: 0 });
    const res = await request(app).get('/api/v1/favorites').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(401);
  });

  it('rejects a token of a deleted user', async () => {
    findUnique.mockResolvedValue(null);
    const token = await signAccessToken({ userId: USER_ID, tokenVersion: 0 });
    expect((await request(app).get('/api/v1/users/me').set('Authorization', `Bearer ${token}`)).status).toBe(401);
  });

  it('keeps the public catalog open without a token', async () => {
    queryRaw.mockResolvedValue([]);
    const res = await request(app).get('/api/v1/destinations/time-travel/time');
    expect(res.status).not.toBe(401);
  });
});

describe('rate limiting', () => {
  it('answers 429 RATE_LIMITED after the limit', async () => {
    const mini = express();
    mini.post('/', createRateLimiter(2), (_req, res) => res.status(204).end());
    mini.use(errorHandler);
    expect((await request(mini).post('/')).status).toBe(204);
    expect((await request(mini).post('/')).status).toBe(204);
    const limited = await request(mini).post('/');
    expect(limited.status).toBe(429);
    expect(limited.body.code).toBe('RATE_LIMITED');
    expect(limited.headers['ratelimit-policy']).toBeDefined();
  });
});

describe('validation', () => {
  it('normalizes e-mail and rejects weak or unknown input', () => {
    expect(registerBodySchema.parse({ email: '  Ayse@Example.COM ', password: 'longenough', displayName: ' Ayşe ' })).toEqual({
      email: 'ayse@example.com',
      password: 'longenough',
      displayName: 'Ayşe',
    });
    expect(registerBodySchema.safeParse({ email: 'a@b.co', password: 'short', displayName: 'A' }).success).toBe(false);
    expect(registerBodySchema.safeParse({ email: 'not-an-email', password: 'longenough', displayName: 'A' }).success).toBe(false);
    expect(registerBodySchema.safeParse({ email: 'a@b.co', password: 'longenough', displayName: 'A', isAdmin: true }).success).toBe(
      false,
    );
    expect(registerBodySchema.safeParse({ email: 'a@b.co', password: 'x'.repeat(129), displayName: 'A' }).success).toBe(false);
  });

  it('validates profile changes', () => {
    expect(updateProfileBodySchema.parse({ preferredCurrency: 'try', homeCountryCode: 'tr', bio: '', avatarUrl: null })).toEqual({
      preferredCurrency: 'TRY',
      homeCountryCode: 'TR',
      bio: null,
      avatarUrl: null,
    });
    expect(updateProfileBodySchema.safeParse({}).success).toBe(false);
    expect(updateProfileBodySchema.safeParse({ avatarUrl: 'http://example.com/a.png' }).success).toBe(false);
    expect(updateProfileBodySchema.safeParse({ avatarUrl: 'javascript:alert(1)' }).success).toBe(false);
    expect(updateProfileBodySchema.safeParse({ preferredCurrency: 'XYZ' }).success).toBe(false);
    expect(updateProfileBodySchema.safeParse({ email: 'new@example.com' }).success).toBe(false);
    expect(updateProfileBodySchema.safeParse({ bio: 'x'.repeat(501) }).success).toBe(false);
  });

  it('requires a different new password', () => {
    expect(changePasswordBodySchema.safeParse({ currentPassword: 'samesame1', newPassword: 'samesame1' }).success).toBe(false);
  });

  it('never echoes a password in validation errors', async () => {
    const res = await request(app)
      .post('/api/v1/auth/register')
      .set({ Origin: ORIGIN, 'X-Requested-With': 'XMLHttpRequest' })
      .send({ email: 'bad', password: 'SecretPw!', displayName: '' });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
    expect(JSON.stringify(res.body)).not.toContain('SecretPw!');
  });
});
