/**
 * Offline tests for the trip endpoints: validation and route protection. The database is
 * mocked; the full flows (ownership, transactions, concurrency) run against PostgreSQL in
 * tests/integration/trips.db.test.ts.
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
const { createTripBodySchema, isCalendarDate, updateTripBodySchema } = await import('../src/validators/trip.validators.js');

const USER_ID = '6f1c2a4e-8b3d-4c5e-9f00-1a2b3c4d5e6f';
const TRIP_ID = '0b9d6f8e-1c2a-4b3d-8e4f-5a6b7c8d9e0f';
const VALID = { name: 'Budapest trip', startDate: '2027-05-06', endDate: '2027-05-11' };

beforeEach(() => {
  findUnique.mockReset();
  queryRaw.mockReset();
  transaction.mockReset();
});

async function signedIn() {
  findUnique.mockResolvedValue({ tokenVersion: 0 });
  return { Authorization: `Bearer ${await signAccessToken({ userId: USER_ID, tokenVersion: 0 })}` };
}

describe('calendar dates', () => {
  it.each(['2027-05-06', '2028-02-29', '2027-12-31'])('accepts %s', (value) => {
    expect(isCalendarDate(value)).toBe(true);
  });

  it.each(['2027-02-29', '2027-02-30', '2027-13-01', '2027-00-10', '2027-5-6', '06.05.2027', '2027-05-06T00:00:00Z', '1899-12-31', ''])(
    'rejects %s',
    (value) => {
      expect(isCalendarDate(value)).toBe(false);
    },
  );
});

describe('create trip body', () => {
  it('trims the name, defaults the cover and the cities, allows a one-day trip', () => {
    expect(createTripBodySchema.parse({ ...VALID, name: '  Budapest trip ', endDate: VALID.startDate })).toEqual({
      ...VALID,
      endDate: VALID.startDate,
      coverImageUrl: null,
      cityIds: [],
    });
  });

  it.each([
    ['blank name', { ...VALID, name: '   ' }, 'name'],
    ['name over 120 characters', { ...VALID, name: 'x'.repeat(121) }, 'name'],
    ['impossible date', { ...VALID, startDate: '2027-02-30' }, 'startDate'],
    ['reversed range', { ...VALID, startDate: '2027-05-12' }, 'endDate'],
    ['http cover', { ...VALID, coverImageUrl: 'http://example.com/a.jpg' }, 'coverImageUrl'],
    ['badly formed city id', { ...VALID, cityIds: ['Budapest!'] }, 'cityIds.0'],
    ['same city twice', { ...VALID, cityIds: ['paris', 'paris'] }, 'cityIds'],
    ['too many cities', { ...VALID, cityIds: Array.from({ length: 51 }, (_, i) => `city-${i}`) }, 'cityIds'],
    ['a user id', { ...VALID, userId: USER_ID }, '(root)'],
    ['an id', { ...VALID, id: TRIP_ID }, '(root)'],
  ])('rejects %s', (_label, body, field) => {
    const result = createTripBodySchema.safeParse(body);
    expect(result.success).toBe(false);
    expect(result.error!.issues.map((issue) => issue.path.map(String).join('.') || '(root)')).toContain(field);
  });

  it('accepts an https cover and clears an empty one', () => {
    expect(createTripBodySchema.parse({ ...VALID, coverImageUrl: 'https://images.example.com/a.jpg' }).coverImageUrl).toBe(
      'https://images.example.com/a.jpg',
    );
    expect(createTripBodySchema.parse({ ...VALID, coverImageUrl: '' }).coverImageUrl).toBeNull();
  });
});

describe('update trip body', () => {
  it('accepts a single field', () => {
    expect(updateTripBodySchema.parse({ name: ' New name ' })).toEqual({ name: 'New name' });
  });

  it('rejects an empty body, unknown fields and a reversed range', () => {
    expect(updateTripBodySchema.safeParse({}).success).toBe(false);
    expect(updateTripBodySchema.safeParse({ userId: USER_ID }).success).toBe(false);
    expect(updateTripBodySchema.safeParse({ startDate: '2027-05-12', endDate: '2027-05-11' }).success).toBe(false);
  });
});

describe('trip routes', () => {
  it.each([
    ['get', '/api/v1/trips'],
    ['post', '/api/v1/trips'],
    ['get', `/api/v1/trips/${TRIP_ID}`],
    ['put', `/api/v1/trips/${TRIP_ID}`],
    ['patch', `/api/v1/trips/${TRIP_ID}`],
    ['delete', `/api/v1/trips/${TRIP_ID}`],
    ['post', `/api/v1/trips/${TRIP_ID}/destinations`],
    ['delete', `/api/v1/trips/${TRIP_ID}/destinations/${TRIP_ID}`],
  ] as const)('%s %s requires a Bearer token', async (method, path) => {
    const res = await request(app)[method](path);
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('UNAUTHENTICATED');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(queryRaw).not.toHaveBeenCalled();
  });

  it('answers a malformed trip id with 400 before touching trips', async () => {
    const res = await request(app).get('/api/v1/trips/42').set(await signedIn());
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'VALIDATION_ERROR', details: [{ field: 'tripId' }] });
    expect(queryRaw).not.toHaveBeenCalled();
  });

  it('answers a malformed destination link id with 400', async () => {
    const res = await request(app).delete(`/api/v1/trips/${TRIP_ID}/destinations/702`).set(await signedIn());
    expect(res.status).toBe(400);
    expect(res.body.details).toEqual([{ field: 'destinationId', message: 'Must be a trip destination id (UUID)' }]);
  });

  it('validates the body before opening a transaction', async () => {
    const res = await request(app).post('/api/v1/trips').set(await signedIn()).send({ ...VALID, name: ' ' });
    expect(res.status).toBe(400);
    expect(res.body.details).toEqual([{ field: 'name', message: 'Must not be blank' }]);
    expect(transaction).not.toHaveBeenCalled();
  });

  it('rejects a body without cityId when adding a destination', async () => {
    const res = await request(app).post(`/api/v1/trips/${TRIP_ID}/destinations`).set(await signedIn()).send({ city: 'paris' });
    expect(res.status).toBe(400);
    expect(transaction).not.toHaveBeenCalled();
  });
});
