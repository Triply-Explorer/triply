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
const { MAX_STOPS_PER_DAY, dateOfDay, dayCountOf, insertStopsTx, plannableDays } = await import('../src/services/itinerary.service.js');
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
    expect(pdfFileName('Ibadan')).toBe('Triply-Ibadan-Itinerary.pdf');
    expect(pdfFileName('Ege Turu: İzmir & Çeşme')).toBe('Triply-Ege-Turu-Izmir-Cesme-Itinerary.pdf');
    expect(pdfFileName('"; rm -rf /')).toBe('Triply-Rm-Rf-Itinerary.pdf');
    expect(pdfFileName('🌍🌍')).toBe('Triply-Trip-Itinerary.pdf');
    expect(pdfFileName('x'.repeat(80))).toMatch(/^Triply-X{1}x{59}-Itinerary\.pdf$/);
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

describe('insertStopsTx (batched stops, as an AI itinerary saves them)', () => {
  const TRIP = '11111111-1111-4111-8111-111111111111';
  const CITY = '22222222-2222-4222-8222-222222222222';
  // A 3-day trip with one city; `used` is what each day already holds.
  function fakeTx(used: { day: number; n: number; next: number }[] = [], cities: string[] = [CITY]) {
    const queryRaw = vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const sql = strings.join('?');
      if (sql.includes('FROM trips')) return [{ start_date: '2027-05-01', end_date: '2027-05-03' }];
      if (sql.includes('FROM trip_destinations')) return (values[1] as string[]).filter((id) => cities.includes(id)).map((id) => ({ id }));
      if (sql.includes('FROM trip_stops')) return used;
      throw new Error(`unexpected query: ${sql}`);
    });
    const executeRaw = vi.fn(async () => 1);
    return { tx: { $queryRaw: queryRaw, $executeRaw: executeRaw } as never, executeRaw };
  }
  const stop = (dayNumber: number, destinationId: string | null = CITY) => ({ dayNumber, name: `Stop on day ${dayNumber}`, destinationId });

  it('adds the stops after the ones already on their days, with one insert', async () => {
    const { tx, executeRaw } = fakeTx([{ day: 1, n: 2, next: 2 }]);
    const ids = await insertStopsTx(tx, TRIP, [stop(1), stop(1), stop(2)]);
    expect(ids).toHaveLength(3);
    expect(executeRaw).toHaveBeenCalledTimes(1);
    const values = executeRaw.mock.calls[0]!.slice(1) as unknown[];
    expect(values).toContainEqual([2, 3, 0]); // positions: after day 1's two stops; day 2 starts at 0
  });

  it('refuses a day outside the trip and writes nothing', async () => {
    const { tx, executeRaw } = fakeTx();
    const error = await insertStopsTx(tx, TRIP, [stop(1), stop(4)]).catch((caught: unknown) => caught);
    expect(error).toMatchObject({ statusCode: 400, code: 'VALIDATION_ERROR', details: [{ field: 'dayNumber' }] });
    expect(executeRaw).not.toHaveBeenCalled();
  });

  it('refuses a city that is not part of the trip and writes nothing', async () => {
    const { tx, executeRaw } = fakeTx();
    const elsewhere = '33333333-3333-4333-8333-333333333333';
    const error = await insertStopsTx(tx, TRIP, [stop(1), stop(2, elsewhere)]).catch((caught: unknown) => caught);
    expect(error).toMatchObject({ statusCode: 400, code: 'VALIDATION_ERROR', details: [{ field: 'destinationId' }] });
    expect(executeRaw).not.toHaveBeenCalled();
  });

  it('refuses more than MAX_STOPS_PER_DAY stops on a day (409) and writes nothing', async () => {
    const { tx, executeRaw } = fakeTx([{ day: 1, n: MAX_STOPS_PER_DAY - 1, next: MAX_STOPS_PER_DAY - 1 }]);
    await expect(insertStopsTx(tx, TRIP, [stop(1)])).resolves.toHaveLength(1);
    const error = await insertStopsTx(tx, TRIP, [stop(2), stop(1), stop(1)]).catch((caught: unknown) => caught);
    expect(error).toMatchObject({ statusCode: 409, code: 'CONFLICT' });
    expect(executeRaw).toHaveBeenCalledTimes(1); // only the first, allowed call inserted
  });
});
