/**
 * Offline tests for shared trips: validation, route protection, token handling and the
 * per-IP limit on invitation tokens. The database is mocked; roles, atomic accept and the
 * invitation lifecycle run against PostgreSQL in tests/integration/tripSharing.db.test.ts.
 */
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const findUnique = vi.hoisted(() => vi.fn());
const queryRaw = vi.hoisted(() => vi.fn());
const transaction = vi.hoisted(() => vi.fn());
vi.mock('../src/config/database.js', () => ({
  prisma: { user: { findUnique }, $queryRaw: queryRaw, $executeRaw: queryRaw, $transaction: transaction },
  disconnectDatabase: vi.fn(),
}));

const { app } = await import('../src/app.js');
const { signAccessToken } = await import('../src/auth/tokens.js');
const { createInvitationToken, hashInvitationToken } = await import('../src/services/tripSharing.service.js');
const { createInvitationBodySchema } = await import('../src/validators/tripSharing.validators.js');

const USER_ID = '6f1c2a4e-8b3d-4c5e-9f00-1a2b3c4d5e6f';
const TRIP_ID = '0b9d6f8e-1c2a-4b3d-8e4f-5a6b7c8d9e0f';
const TOKEN = 'A'.repeat(43);

beforeEach(() => {
  findUnique.mockReset();
  queryRaw.mockReset();
  transaction.mockReset();
});

async function signedIn() {
  findUnique.mockResolvedValue({ tokenVersion: 0 });
  return { Authorization: `Bearer ${await signAccessToken({ userId: USER_ID, tokenVersion: 0 })}` };
}

describe('invitation tokens', () => {
  it('are 256-bit base64url and stored as a SHA-256 hex hash only', () => {
    const { token, hash } = createInvitationToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).toBe(hashInvitationToken(token));
    expect(hash).not.toContain(token);
    expect(createInvitationToken().token).not.toBe(token);
  });
});

describe('create invitation body', () => {
  it('defaults to 7 days', () => {
    expect(createInvitationBodySchema.parse({ role: 'viewer' })).toEqual({ role: 'viewer', expiresInDays: 7 });
  });

  it.each([
    ['owner role', { role: 'owner' }],
    ['upper case role', { role: 'EDITOR' }],
    ['no role', {}],
    ['0 days', { role: 'editor', expiresInDays: 0 }],
    ['31 days', { role: 'editor', expiresInDays: 31 }],
    ['fractional days', { role: 'editor', expiresInDays: 1.5 }],
    ['a trip id', { role: 'editor', tripId: TRIP_ID }],
  ])('rejects %s', (_label, body) => {
    expect(createInvitationBodySchema.safeParse(body).success).toBe(false);
  });
});

describe('shared-trip routes', () => {
  it.each([
    ['get', `/api/v1/trips/${TRIP_ID}/members`],
    ['delete', `/api/v1/trips/${TRIP_ID}/members/${USER_ID}`],
    ['post', `/api/v1/trips/${TRIP_ID}/leave`],
    ['post', `/api/v1/trips/${TRIP_ID}/invite-links`],
    ['get', `/api/v1/trips/${TRIP_ID}/invite-links`],
    ['delete', `/api/v1/trips/${TRIP_ID}/invite-links/${TRIP_ID}`],
    ['post', '/api/v1/invitations/accept'],
  ] as const)('%s %s requires sign-in', async (method, path) => {
    const res = await request(app)[method](path).send({ token: TOKEN });
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('UNAUTHENTICATED');
    expect(queryRaw).not.toHaveBeenCalled();
  });

  it('rejects a malformed token without touching the database or echoing it', async () => {
    const secret = 'not-a-token-' + 'x'.repeat(40);
    const res = await request(app).post('/api/v1/invitations/preview').send({ token: secret });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
    expect(JSON.stringify(res.body)).not.toContain(secret);
    expect(queryRaw).not.toHaveBeenCalled();
  });

  it('does not accept the token in the URL', async () => {
    const res = await request(app).get(`/api/v1/invitations/${TOKEN}`);
    expect(res.status).toBe(404);
    expect(queryRaw).not.toHaveBeenCalled();
  });

  it('validates path ids and bodies before any query', async () => {
    const auth = await signedIn();
    const badId = await request(app).get('/api/v1/trips/not-a-uuid/members').set(auth);
    expect(badId.status).toBe(400);
    const badBody = await request(app).post(`/api/v1/trips/${TRIP_ID}/invite-links`).set(auth).send({ role: 'owner' });
    expect(badBody.status).toBe(400);
    expect(badBody.body.details).toEqual([{ field: 'role', message: 'Must be editor or viewer' }]);
    expect(queryRaw).not.toHaveBeenCalled();
  });

  it('returns an unknown invitation as 404 and never caches the preview', async () => {
    queryRaw.mockResolvedValueOnce([]);
    const res = await request(app).post('/api/v1/invitations/preview').send({ token: TOKEN });
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('RESOURCE_NOT_FOUND');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(JSON.stringify(res.body)).not.toContain(TOKEN);
  });
});

// Last: it uses up this process's invitation-token budget (INVITE_RATE_LIMIT_MAX, default 30).
describe('invitation token rate limit', () => {
  it('answers 429 once 30 preview/accept attempts came from one address in 15 minutes', async () => {
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 35; attempt += 1) {
      const path = attempt % 2 === 0 ? '/api/v1/invitations/preview' : '/api/v1/invitations/accept';
      statuses.push((await request(app).post(path).send({ token: 'guess' })).status);
    }
    const first = statuses.indexOf(429);
    // Earlier tests in this file already spent a few attempts of the same budget.
    expect(first).toBeGreaterThan(20);
    expect(first).toBeLessThanOrEqual(30);
    expect(statuses.slice(0, first).every((status) => status === 400 || status === 401)).toBe(true);
    expect(statuses.slice(first).every((status) => status === 429)).toBe(true);
    const limited = await request(app).post('/api/v1/invitations/preview').send({ token: TOKEN });
    expect(limited.body.code).toBe('RATE_LIMITED');
    expect(limited.headers['ratelimit-policy']).toBeDefined();
    expect(queryRaw).not.toHaveBeenCalled();
  });
});
