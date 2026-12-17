/**
 * Offline tests for the itinerary, photo, collaboration, sharing and account-deletion endpoints:
 * validation, file-type detection, route protection and the PDF helpers. The database is mocked;
 * the full flows run against PostgreSQL in tests/integration/itinerary.db.test.ts.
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
const { createStopBodySchema, updateStopBodySchema, reorderStopsBodySchema } = await import('../src/validators/itinerary.validators.js');
const { inviteBodySchema } = await import('../src/validators/collaboration.validators.js');
const { sniffImageType } = await import('../src/services/photo.service.js');
const { dateOfDay, dayCountOf, plannableDays } = await import('../src/services/itinerary.service.js');
const { formatDateRange, pdfFileName } = await import('../src/services/tripPdf.service.js');
const { hashShareToken } = await import('../src/services/share.service.js');

const USER_ID = '6f1c2a4e-8b3d-4c5e-9f00-1a2b3c4d5e6f';
const TRIP_ID = '0b9d6f8e-1c2a-4b3d-8e4f-5a6b7c8d9e0f';
const STOP_ID = '1c2a4b3d-8e4f-4a6b-9c8d-9e0f0b9d6f8e';

beforeEach(() => {
  findUnique.mockReset();
  queryRaw.mockReset();
  transaction.mockReset();
});

async function signedIn() {
  findUnique.mockResolvedValue({ tokenVersion: 0 });
  return { Authorization: `Bearer ${await signAccessToken({ userId: USER_ID, tokenVersion: 0 })}` };
}

describe('days of a trip', () => {
  it('counts both dates, across months and leap days', () => {
    expect(dayCountOf('2027-06-01', '2027-06-01')).toBe(1);
    expect(dayCountOf('2027-06-29', '2027-07-02')).toBe(4);
    expect(dayCountOf('2028-02-28', '2028-03-01')).toBe(3);
    expect(dateOfDay('2028-02-28', 2)).toBe('2028-02-29');
    expect(dateOfDay('2027-12-31', 2)).toBe('2028-01-01');
  });

  it('plans at most 366 days', () => {
    expect(plannableDays('2027-01-01', '2029-12-31')).toBe(366);
  });
});

describe('stop bodies', () => {
  it('trims text, turns empty optional text into null and keeps line breaks in notes', () => {
    expect(createStopBodySchema.parse({ dayNumber: 2, name: '  Louvre ', note: ' Line 1\nLine 2 ', address: '' })).toEqual({
      dayNumber: 2,
      name: 'Louvre',
      note: 'Line 1\nLine 2',
      address: null,
    });
  });

  it.each([
    ['a text day number', { dayNumber: '2', name: 'A' }],
    ['a fractional day', { dayNumber: 1.5, name: 'A' }],
    ['day 367', { dayNumber: 367, name: 'A' }],
    ['a long name', { dayNumber: 1, name: 'x'.repeat(121) }],
    ['a control character', { dayNumber: 1, name: 'A\u0007' }],
    ['a 12-hour time', { dayNumber: 1, name: 'A', startTime: '9:30' }],
    ['a latitude without longitude', { dayNumber: 1, name: 'A', latitude: 10 }],
    ['latitude out of range', { dayNumber: 1, name: 'A', latitude: 91, longitude: 0 }],
    ['a malformed city link', { dayNumber: 1, name: 'A', destinationId: 'rome' }],
    ['an unknown field', { dayNumber: 1, name: 'A', position: 0 }],
  ])('rejects %s', (_label, body) => {
    expect(createStopBodySchema.safeParse(body).success).toBe(false);
  });

  it('accepts any single field on update, null clears, and nothing at all is refused', () => {
    expect(updateStopBodySchema.parse({ note: null })).toEqual({ note: null });
    expect(updateStopBodySchema.parse({ latitude: null, longitude: null })).toEqual({ latitude: null, longitude: null });
    expect(updateStopBodySchema.safeParse({}).success).toBe(false);
    expect(updateStopBodySchema.safeParse({ latitude: null, longitude: 3 }).success).toBe(false);
  });

  it('refuses a reorder list that repeats an id', () => {
    expect(reorderStopsBodySchema.safeParse({ stopIds: [STOP_ID, STOP_ID.toUpperCase()] }).success).toBe(false);
    expect(reorderStopsBodySchema.safeParse({ stopIds: [STOP_ID, TRIP_ID] }).success).toBe(true);
  });
});

describe('invitation body', () => {
  it('normalizes the e-mail and allows only member roles', () => {
    expect(inviteBodySchema.parse({ email: ' Ayfer@Example.COM ', role: 'VIEWER' })).toEqual({ email: 'ayfer@example.com', role: 'VIEWER' });
    expect(inviteBodySchema.safeParse({ email: 'a@example.com', role: 'OWNER' }).success).toBe(false);
    expect(inviteBodySchema.safeParse({ email: 'not-an-email', role: 'EDITOR' }).success).toBe(false);
  });
});

describe('image type detection', () => {
  it.each([
    ['JPEG', [0xff, 0xd8, 0xff, 0xe0, 0, 0], 'image/jpeg'],
    ['PNG', [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0], 'image/png'],
    ['WebP', [...Buffer.from('RIFF'), 1, 2, 3, 4, ...Buffer.from('WEBPVP8 ')], 'image/webp'],
  ] as const)('recognizes %s by its signature', (_label, bytes, type) => {
    expect(sniffImageType(Buffer.from(bytes))).toBe(type);
  });

  it.each([
    ['HTML', Buffer.from('<html><body>hi</body></html>')],
    ['SVG', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')],
    ['GIF', Buffer.from('GIF89a......')],
    ['a RIFF that is not WebP', Buffer.from('RIFF1234WAVEfmt ')],
    ['too short', Buffer.from([0xff, 0xd8])],
  ])('rejects %s', (_label, data) => {
    expect(sniffImageType(data)).toBeUndefined();
  });
});

describe('PDF helpers', () => {
  it('makes a safe ASCII file name', () => {
    expect(pdfFileName('Ege Turu: İzmir & Çeşme')).toBe('ege-turu-izmir-cesme-itinerary.pdf');
    expect(pdfFileName('"; rm -rf /')).toBe('rm-rf-itinerary.pdf');
    expect(pdfFileName('🌍🌍')).toBe('trip-itinerary.pdf');
  });

  it('writes the date range with the number of days', () => {
    expect(formatDateRange('2027-06-01', '2027-06-04')).toBe('1 June 2027 – 4 June 2027 · 4 days');
    expect(formatDateRange('2027-06-01', '2027-06-01')).toBe('1 June 2027 · 1 day');
  });
});

describe('share tokens', () => {
  it('are stored as lower-case SHA-256 hex', () => {
    expect(hashShareToken('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('answers a malformed token with 404 without touching the database', async () => {
    const res = await request(app).get('/api/v1/shared/short');
    expect(res.status).toBe(404);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(queryRaw).not.toHaveBeenCalled();
  });
});

describe('route protection', () => {
  it.each([
    ['post', `/api/v1/trips/${TRIP_ID}/stops`],
    ['patch', `/api/v1/trips/${TRIP_ID}/stops/${STOP_ID}`],
    ['delete', `/api/v1/trips/${TRIP_ID}/stops/${STOP_ID}`],
    ['put', `/api/v1/trips/${TRIP_ID}/days/1/order`],
    ['put', `/api/v1/trips/${TRIP_ID}/destinations/order`],
    ['post', `/api/v1/trips/${TRIP_ID}/stops/${STOP_ID}/photos`],
    ['get', `/api/v1/trips/${TRIP_ID}/stops/${STOP_ID}/photos/${STOP_ID}`],
    ['get', `/api/v1/trips/${TRIP_ID}/pdf`],
    ['get', `/api/v1/trips/${TRIP_ID}/members`],
    ['post', `/api/v1/trips/${TRIP_ID}/invitations`],
    ['post', `/api/v1/trips/${TRIP_ID}/share-link`],
    ['get', '/api/v1/users/me/invitations'],
    ['post', `/api/v1/users/me/invitations/${STOP_ID}/accept`],
    ['delete', '/api/v1/users/me'],
  ] as const)('%s %s requires a Bearer token', async (method, path) => {
    const res = await request(app)[method](path);
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('UNAUTHENTICATED');
    expect(queryRaw).not.toHaveBeenCalled();
  });

  it('validates path and body before opening a transaction', async () => {
    const auth = await signedIn();
    const badDay = await request(app).put(`/api/v1/trips/${TRIP_ID}/days/0/order`).set(auth).send({ stopIds: [] });
    expect(badDay.status).toBe(400);
    const badStop = await request(app).post(`/api/v1/trips/${TRIP_ID}/stops`).set(auth).send({ dayNumber: 1 });
    expect(badStop.body.details).toEqual([{ field: 'name', message: 'Must be 1-120 characters' }]);
    const badPhoto = await request(app).post(`/api/v1/trips/${TRIP_ID}/stops/${STOP_ID}/photos`).set(auth).set('Content-Type', 'text/plain').send('hello');
    expect(badPhoto.status).toBe(415);
    const badDelete = await request(app).delete('/api/v1/users/me').set(auth).send({});
    expect(badDelete.status).toBe(400);
    expect(transaction).not.toHaveBeenCalled();
  });
});
