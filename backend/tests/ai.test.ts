/**
 * Offline tests for Triply AI: configuration, validation, grounding of the model's answer in
 * real data, invalid model output, provider failures, permissions, idempotent applies and stale
 * (concurrently edited) trips. The model, the database and the place search are faked; the
 * access checks (requireTripRole), validators, proposal store and apply logic are the real ones.
 * The same flows against PostgreSQL are in tests/integration/ai.db.test.ts.
 */
import Anthropic from '@anthropic-ai/sdk';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// ---- Fake database (only the statements Triply AI issues) ----

interface FakeStop {
  id: string;
  dayNumber: number;
  position: number;
  name: string;
  startTime: string | null;
  latitude: number | null;
  longitude: number | null;
  note: string | null;
  destinationId: string | null;
}

const db = vi.hoisted(() => ({
  role: 'OWNER' as 'OWNER' | 'EDITOR' | 'VIEWER' | null,
  version: 1,
  endDate: '2027-05-02',
  stops: [] as FakeStop[],
  executed: [] as string[],
  nextId: 1,
  noCities: false,
}));

const sqlOf = (strings: TemplateStringsArray | readonly string[]) => Array.from(strings).join('?');

const CITY_ROWS = [
  { slug: 'izmir', name: 'İzmir', country_code: 'TR', country_name: 'Türkiye', admin_region: 'İzmir', latitude: 38.4237, longitude: 27.1428, population: 2_900_000, is_capital: false, description: 'Port city on the Aegean.' },
  { slug: 'selcuk', name: 'Selçuk', country_code: 'TR', country_name: 'Türkiye', admin_region: 'İzmir', latitude: 37.9508, longitude: 27.3683, population: 36_000, is_capital: false, description: null },
];

const queryRaw = vi.hoisted(() =>
  vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const sql = sqlOf(strings);
    if (sql.includes('AS role FROM trips')) return db.role === null ? [] : [{ role: db.role }];
    if (sql.includes('AS version FROM trips')) return [{ version: String(db.version) }];
    if (sql.includes('count(*)::int AS n FROM trip_stops')) {
      // Batched: one row per requested day that has stops (GROUP BY day_number).
      const days = values[1] as number[];
      return days
        .map((day) => ({ day, n: db.stops.filter((stop) => stop.dayNumber === day).length }))
        .filter((row) => row.n > 0);
    }
    if (sql.includes('FROM cities c JOIN countries co')) return CITY_ROWS;
    if (sql.includes('FROM countries WHERE code')) return values[0] === 'TR' ? [{ code: 'TR', name: 'Türkiye' }] : [];
    throw new Error(`Unexpected query: ${sql}`);
  }),
);

const executeRaw = vi.hoisted(() =>
  vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const sql = sqlOf(strings);
    db.executed.push(sql);
    if (sql.includes('DELETE FROM trip_stops')) {
      const ids = values[0] as string[];
      const before = db.stops.length;
      db.stops = db.stops.filter((stop) => !ids.includes(stop.id));
      return before - db.stops.length;
    }
    if (sql.includes('UPDATE trip_stops SET day_number')) {
      const stop = db.stops.find((item) => item.id === values[2]);
      if (stop === undefined) return 0;
      stop.dayNumber = values[0] as number;
      stop.startTime = values[1] as string | null;
      return 1;
    }
    if (sql.includes('UPDATE trip_stops AS s SET position')) {
      const positions = values[1] as number[];
      (values[0] as string[]).forEach((id, index) => {
        const stop = db.stops.find((item) => item.id === id);
        if (stop) stop.position = positions[index]!;
      });
      return (values[0] as string[]).length;
    }
    if (sql.includes('SET end_date')) {
      db.endDate = values[0] as string;
      return 1;
    }
    if (sql.includes('UPDATE trips SET updated_at')) {
      db.version++;
      return 1;
    }
    throw new Error(`Unexpected statement: ${sql}`);
  }),
);

const findUnique = vi.hoisted(() => vi.fn());
const transaction = vi.hoisted(() => vi.fn());
vi.mock('../src/config/database.js', () => {
  const prisma = { $queryRaw: queryRaw, $executeRaw: executeRaw, $transaction: transaction, user: { findUnique } };
  transaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => fn(prisma));
  return { prisma, disconnectDatabase: vi.fn() };
});

// Trip reads and inserts are faked at the service level (their SQL has its own tests).
const TRIP_ID = '7a1c2a4e-8b3d-4c5e-9f00-1a2b3c4d5e70';
const tripOf = () => ({
  id: TRIP_ID,
  name: 'Aegean weekend',
  startDate: '2027-05-01',
  endDate: db.endDate,
  coverImageUrl: null,
  role: db.role ?? 'OWNER',
  owner: { displayName: 'Ada' },
  destinations: db.noCities ? [] : [
    { id: 'link-izmir', cityId: 'izmir', name: 'İzmir', country: 'Türkiye', countryCode: 'TR', continent: 'Asia', latitude: 38.4237, longitude: 27.1428, imageUrl: null, addedAt: '2027-01-01T00:00:00.000Z' },
  ],
  createdAt: '2027-01-01T00:00:00.000Z',
  updatedAt: '2027-01-01T00:00:00.000Z',
});

const insertTripTx = vi.hoisted(() => vi.fn());
vi.mock('../src/services/trip.service.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  findTripFor: vi.fn(async () => tripOf()),
  insertTripTx,
}));

const insertStopTx = vi.hoisted(() => vi.fn());
// The batched insert's SQL runs against PostgreSQL in tests/integration; here it adds each stop
// through the per-stop fake, so the assertions on insertStopTx's calls keep their meaning.
const insertStopsTx = vi.hoisted(() =>
  vi.fn(async (tx: unknown, tripId: string, stops: unknown[]) => {
    const ids: string[] = [];
    for (const stop of stops) ids.push((await insertStopTx(tx, tripId, stop)) as string);
    return ids;
  }),
);
vi.mock('../src/services/itinerary.service.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('../src/services/itinerary.service.js')>();
  return {
    ...original,
    insertStopTx,
    insertStopsTx,
    daysOf: vi.fn(async (_db: unknown, _tripId: string, startDate: string, endDate: string) => {
      const count = original.dayCountOf(startDate, endDate);
      return Array.from({ length: count }, (_, i) => ({
        dayNumber: i + 1,
        date: original.dateOfDay(startDate, i + 1),
        stops: db.stops
          .filter((stop) => stop.dayNumber === i + 1)
          .sort((a, b) => a.position - b.position)
          .map((stop) => ({ ...stop, address: null, photos: [], createdAt: '', updatedAt: '' })),
      }));
    }),
  };
});

// Places (Geoapify) and dishes (catalog).
const getDestinationPlaces = vi.hoisted(() => vi.fn());
vi.mock('../src/services/places.service.js', () => ({ getDestinationPlaces }));
const listDestinationFoods = vi.hoisted(() => vi.fn());
vi.mock('../src/services/localFood.service.js', () => ({ listDestinationFoods }));

const { app } = await import('../src/app.js');
const { env } = await import('../src/config/env.js');
const { signAccessToken } = await import('../src/auth/tokens.js');
const { AppError } = await import('../src/utils/AppError.js');
const { ExternalServiceError } = await import('../src/integrations/externalServiceError.js');
const anthropicClient = await import('../src/integrations/anthropic/anthropic.client.js');
const { setAiProviderForTests, parseStructured, readStructuredResponse, describeProviderError } = anthropicClient;
const { itineraryProposals } = await import('../src/services/ai/itineraryPlanner.service.js');
const { editProposals, assistantOutputSchema, clearItineraryCache, TRIP_ITINERARY_INSTRUCTIONS } = await import(
  '../src/services/ai/tripAssistant.service.js'
);
const { ProposalStore } = await import('../src/services/ai/proposalStore.js');

const OWNER = '6f1c2a4e-8b3d-4c5e-9f00-1a2b3c4d5e6f';
const OTHER = '6f1c2a4e-8b3d-4c5e-9f00-1a2b3c4d5e60';

const place = (id: string, name: string, category: string, latitude: number, longitude: number) => ({
  id,
  name,
  localName: null,
  category,
  description: null,
  address: `${name} address`,
  latitude,
  longitude,
  distance: 100,
  source: { provider: 'openstreetmap', attribution: '© OpenStreetMap contributors' },
});

// References as the model sees them: İzmir P1-P4 and F1, then Selçuk P5-P6.
const SIGHTS: Record<string, unknown[]> = {
  izmir: [
    place('a', 'Clock Tower', 'attraction', 38.4189, 27.1287),
    place('b', 'Kemeraltı Bazaar', 'attraction', 38.4187, 27.1302),
    place('c', 'İzmir Archaeology Museum', 'museum', 38.4135, 27.1291),
  ],
  selcuk: [place('e', 'Ephesus Ancient City', 'historic', 37.9395, 27.3417), place('f', 'Ephesus Museum', 'museum', 37.9474, 27.3671)],
};
const FOOD_PLACES: Record<string, unknown[]> = { izmir: [place('d', 'Sakız', 'restaurant', 38.4319, 27.1424)], selcuk: [] };

/** Model answers come from here, as JSON text (parsed and validated like a real answer). */
let nextAnswer: unknown;
const generateStructured = vi.fn(async (req: { schema: Parameters<typeof parseStructured>[0] }) =>
  parseStructured(req.schema, typeof nextAnswer === 'string' ? nextAnswer : JSON.stringify(nextAnswer)),
);

async function auth(userId = OWNER) {
  findUnique.mockResolvedValue({ tokenVersion: 0 });
  return { Authorization: `Bearer ${await signAccessToken({ userId, tokenVersion: 0 })}` };
}

beforeEach(() => {
  db.role = 'OWNER';
  db.version = 1;
  db.endDate = '2027-05-02';
  db.executed = [];
  db.nextId = 1;
  db.noCities = false;
  db.stops = [
    { id: '11111111-1111-4111-8111-111111111111', dayNumber: 1, position: 0, name: 'Breakfast by the sea', startTime: '09:00', latitude: null, longitude: null, note: 'My own plan', destinationId: 'link-izmir' },
    { id: '22222222-2222-4222-8222-222222222222', dayNumber: 2, position: 0, name: 'Clock Tower', startTime: null, latitude: 38.4189, longitude: 27.1287, note: null, destinationId: 'link-izmir' },
  ];
  getDestinationPlaces.mockReset().mockImplementation(async (slug: string, query: { categories: string[] }) => ({
    places: [...(SIGHTS[slug] ?? []), ...(FOOD_PLACES[slug] ?? [])].filter((p) => query.categories.includes((p as { category: string }).category)),
    meta: {},
  }));
  listDestinationFoods.mockReset().mockImplementation(async (slug: string) =>
    slug === 'izmir'
      ? [{ id: 'boyoz', name: 'Boyoz', description: 'A flaky pastry of İzmir.', imageUrl: null, imageAttribution: null, scope: 'city', region: null, sourceUrl: null, featuredRank: 1 }]
      : [],
  );
  insertTripTx.mockReset().mockResolvedValue({ tripId: TRIP_ID, linkIdBySlug: new Map([['izmir', 'link-izmir'], ['selcuk', 'link-selcuk']]) });
  insertStopsTx.mockClear();
  insertStopTx.mockReset().mockImplementation(async (_tx: unknown, _tripId: string, body: FakeStop & { note: string }) => {
    const id = `00000000-0000-4000-8000-${String(db.nextId++).padStart(12, '0')}`;
    db.stops.push({ ...body, id, position: 99 });
    return id;
  });
  generateStructured.mockClear();
  setAiProviderForTests({ generateStructured } as never);
  itineraryProposals.clear();
  editProposals.clear();
});
afterEach(() => {
  setAiProviderForTests(null);
  env.ANTHROPIC_API_KEY = undefined;
});

const GENERATE = { cities: ['izmir', 'selcuk'], startDate: '2027-05-01', endDate: '2027-05-03' };
const GOOD_ITINERARY = {
  tripName: 'Aegean history',
  days: [
    { dayNumber: 1, citySlug: 'izmir', theme: 'Old town', stops: [
      { ref: 'P1', startTime: '10:00', note: 'Start at the square.' },
      { ref: 'P2', startTime: '25:99', note: 'Browse the bazaar.' },
      { ref: 'P99', startTime: null, note: 'Invented place' },
      { ref: 'P5', startTime: null, note: 'Wrong city for day 1' },
      { ref: 'F1', startTime: null, note: 'Try it warm.' },
    ] },
    { dayNumber: 3, citySlug: 'selcuk', theme: 'Ephesus', stops: [
      { ref: 'P5', startTime: '09:00', note: 'Go early.' },
      { ref: 'P1', startTime: null, note: 'Duplicate' },
    ] },
    { dayNumber: 9, citySlug: 'izmir', theme: 'Outside', stops: [] },
  ],
  notes: ['Check opening times before you go.'],
};

describe('Triply AI configuration and access', () => {
  it('answers 503 SERVICE_NOT_CONFIGURED without an AI provider key', async () => {
    setAiProviderForTests(null);
    env.ANTHROPIC_API_KEY = undefined;
    env.GEMINI_API_KEY = undefined;
    const res = await request(app).post('/api/v1/ai/itineraries').set(await auth()).send(GENERATE);
    expect(res.status).toBe(503);
    expect(res.body.code).toBe('SERVICE_NOT_CONFIGURED');
  });

  it('requires a signed-in user', async () => {
    const res = await request(app).post('/api/v1/ai/itineraries').send(GENERATE);
    expect(res.status).toBe(401);
    expect(generateStructured).not.toHaveBeenCalled();
  });

  it('validates requests before calling the model', async () => {
    const headers = await auth();
    const tooLong = await request(app).post('/api/v1/ai/itineraries').set(headers).send({ ...GENERATE, endDate: '2027-06-30' });
    expect(tooLong.status).toBe(400);
    const tooMany = await request(app)
      .post('/api/v1/ai/itineraries')
      .set(headers)
      .send({ ...GENERATE, cities: ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8', 'a9'] });
    expect(tooMany.status).toBe(400);
    const chat = await request(app)
      .post(`/api/v1/trips/${TRIP_ID}/ai/chat`)
      .set(headers)
      .send({ messages: [{ role: 'user', content: 'Hi' }, { role: 'assistant', content: 'Hello' }] });
    expect(chat.status).toBe(400);
    expect(generateStructured).not.toHaveBeenCalled();
  });
});

describe('itinerary generation', () => {
  it('keeps only real candidates and reports everything it dropped', async () => {
    nextAnswer = GOOD_ITINERARY;
    const res = await request(app).post('/api/v1/ai/itineraries').set(await auth()).send(GENERATE);
    expect(res.status).toBe(200);
    const { draft, skipped, proposalId } = res.body.data;
    expect(proposalId).toMatch(/^[0-9a-f-]{36}$/);
    expect(draft.days).toHaveLength(3);
    // Names and coordinates come from the place data, never from the model.
    expect(draft.days[0].stops.map((stop: { name: string }) => stop.name)).toEqual(['Clock Tower', 'Kemeraltı Bazaar', 'Boyoz']);
    expect(draft.days[0].stops[0]).toMatchObject({ latitude: 38.4189, longitude: 27.1287, startTime: '10:00' });
    expect(draft.days[0].stops[1].startTime).toBeNull(); // 25:99 is not a time
    expect(draft.days[0].stops[2]).toMatchObject({ category: 'local-food', latitude: null });
    // Day 2 was not planned: an empty day in the previous city.
    expect(draft.days[1]).toMatchObject({ citySlug: 'izmir', stops: [] });
    expect(draft.days[2].stops.map((stop: { name: string }) => stop.name)).toEqual(['Ephesus Ancient City']);
    expect(draft.days[2].transfer).toMatchObject({ from: 'izmir', to: 'selcuk' });
    expect(draft.days[2].transfer.straightLineKm).toBeGreaterThan(40);
    expect(draft.cities.map((city: { slug: string }) => city.slug)).toEqual(['izmir', 'selcuk']);
    expect(skipped).toHaveLength(4); // invented ref, wrong city, duplicate, day 9
    // Nothing was saved.
    expect(insertTripTx).not.toHaveBeenCalled();
    expect(db.executed).toEqual([]);
  });

  it('never shows internal reference codes in notes, themes, notes or the trip name', async () => {
    nextAnswer = {
      tripName: 'P1 and F1 weekend',
      days: [
        { dayNumber: 1, citySlug: 'izmir', theme: 'P2 and old town', stops: [
          { ref: 'P1', startTime: '10:00', note: 'Start at P1 Clock Tower, then walk to P2.' },
          { ref: 'F1', startTime: '12:30', note: 'Enjoy a traditional lunch. Remember to try F1 warm, 150 TL a plate.' },
        ] },
      ],
      notes: ['Boyoz (F1) is best in the morning; P4 opens at 12:00.'],
    };
    const headers = await auth();
    const res = await request(app).post('/api/v1/ai/itineraries').set(headers).send(GENERATE);
    expect(res.status).toBe(200);
    const { draft, proposalId } = res.body.data;
    expect(draft.name).toBe('Clock Tower and Boyoz weekend');
    expect(draft.days[0].theme).toBe('Kemeraltı Bazaar and old town');
    expect(draft.days[0].stops.map((stop: { aiNote: string }) => stop.aiNote)).toEqual([
      'Start at Clock Tower, then walk to Kemeraltı Bazaar.',
      'Enjoy a traditional lunch. Remember to try Boyoz warm, 150 TL a plate.',
    ]);
    expect(draft.notes).toEqual(['Boyoz is best in the morning; Sakız opens at 12:00.']);

    // The saved stops carry the cleaned notes too.
    const applied = await request(app).post(`/api/v1/ai/itineraries/${proposalId}/apply`).set(headers).send({});
    expect(applied.status).toBe(201);
    const savedNotes = insertStopTx.mock.calls.map((call) => (call[2] as { note: string }).note);
    expect(savedNotes).toHaveLength(2);
    for (const note of savedNotes) expect(note).not.toMatch(/\b[PF]\d+\b/);
    expect(savedNotes[1]).toContain('Remember to try Boyoz warm, 150 TL a plate.');
  });

  it('answers 502 AI_INVALID_OUTPUT for an answer that is not JSON or not the schema', async () => {
    const headers = await auth();
    for (const answer of ['not json at all', { tripName: 'x', days: 'nope', notes: [] }]) {
      nextAnswer = answer;
      const res = await request(app).post('/api/v1/ai/itineraries').set(headers).send(GENERATE);
      expect(res.status).toBe(502);
      expect(res.body.code).toBe('AI_INVALID_OUTPUT');
    }
  });

  it('answers 502 when no suggested stop is a real place', async () => {
    nextAnswer = { tripName: 'x', days: [{ dayNumber: 1, citySlug: 'izmir', theme: '', stops: [{ ref: 'P404', startTime: null, note: '' }] }], notes: [] };
    const res = await request(app).post('/api/v1/ai/itineraries').set(await auth()).send(GENERATE);
    expect(res.status).toBe(502);
  });

  it('passes provider failures on as 503 and never saves anything', async () => {
    generateStructured.mockRejectedValueOnce(new AppError('Triply AI is unavailable right now.', 503, 'AI_UNAVAILABLE'));
    const res = await request(app).post('/api/v1/ai/itineraries').set(await auth()).send(GENERATE);
    expect(res.status).toBe(503);
    expect(res.body.code).toBe('AI_UNAVAILABLE');
    expect(insertTripTx).not.toHaveBeenCalled();
  });

  it('falls back to dishes when the place search is unavailable', async () => {
    getDestinationPlaces.mockRejectedValue(new AppError('Places service is not configured', 503, 'SERVICE_NOT_CONFIGURED'));
    nextAnswer = { tripName: 'x', days: [{ dayNumber: 1, citySlug: 'izmir', theme: '', stops: [{ ref: 'F1', startTime: null, note: '' }] }], notes: [] };
    const res = await request(app).post('/api/v1/ai/itineraries').set(await auth()).send({ ...GENERATE, cities: ['izmir'] });
    expect(res.status).toBe(200);
    expect(res.body.data.placesUnavailable).toEqual(['izmir']);
    expect(res.body.data.draft.days[0].stops[0].name).toBe('Boyoz');
  });

  it('keeps the other places when one sight category times out', async () => {
    const places = getDestinationPlaces.getMockImplementation()!;
    getDestinationPlaces.mockImplementation(async (slug: string, query: { categories: string[] }) => {
      if (query.categories.includes('historic')) throw new ExternalServiceError('geoapify', 'TIMEOUT');
      return places(slug, query);
    });
    nextAnswer = { tripName: 'x', days: [{ dayNumber: 1, citySlug: 'izmir', theme: '', stops: [{ ref: 'P1', startTime: null, note: '' }] }], notes: [] };
    const res = await request(app).post('/api/v1/ai/itineraries').set(await auth()).send({ ...GENERATE, cities: ['izmir'] });
    expect(res.status).toBe(200);
    expect(res.body.data.placesUnavailable).toEqual([]);
    expect(res.body.data.draft.days[0].stops[0].name).toBe('Clock Tower');
    const prompt = (generateStructured.mock.calls[0]![0] as unknown as { messages: { content: string }[] }).messages[0]!.content;
    for (const name of ['Clock Tower', 'Kemeraltı Bazaar', 'İzmir Archaeology Museum', 'Sakız']) expect(prompt).toContain(name);
  });

  it('answers 503 when there is no verified data at all', async () => {
    getDestinationPlaces.mockRejectedValue(new AppError('Places service is not configured', 503, 'SERVICE_NOT_CONFIGURED'));
    const res = await request(app).post('/api/v1/ai/itineraries').set(await auth()).send({ ...GENERATE, cities: ['selcuk'] });
    expect(res.status).toBe(503);
    expect(generateStructured).not.toHaveBeenCalled();
  });

  it('saves a preview once, even when the apply is repeated or sent twice at the same time', async () => {
    const headers = await auth();
    nextAnswer = GOOD_ITINERARY;
    const preview = await request(app).post('/api/v1/ai/itineraries').set(headers).send(GENERATE);
    const url = `/api/v1/ai/itineraries/${preview.body.data.proposalId}/apply`;
    const [a, b] = await Promise.all([
      request(app).post(url).set(headers).send({ omitStops: ['F1'] }),
      request(app).post(url).set(headers).send({ omitStops: ['F1'] }),
    ]);
    const c = await request(app).post(url).set(headers).send({});
    expect([a.status, b.status, c.status]).toEqual([201, 201, 201]);
    expect(insertTripTx).toHaveBeenCalledTimes(1);
    expect(a.body.data.id).toBe(TRIP_ID);
    expect(b.body.data.id).toBe(TRIP_ID);
    // Clock Tower, Kemeraltı (Boyoz omitted), Ephesus Ancient City.
    expect(insertStopTx).toHaveBeenCalledTimes(3);
    const firstStop = insertStopTx.mock.calls[0]![2];
    expect(firstStop).toMatchObject({ name: 'Clock Tower', latitude: 38.4189, destinationId: 'link-izmir' });
    expect(firstStop.note).toContain('Suggested by Triply AI');
    expect(insertTripTx.mock.calls[0]![2]).toMatchObject({ name: 'Aegean history', cityIds: ['izmir', 'selcuk'] });
  });

  it('does not let another user apply a preview', async () => {
    nextAnswer = GOOD_ITINERARY;
    const preview = await request(app).post('/api/v1/ai/itineraries').set(await auth()).send(GENERATE);
    const res = await request(app)
      .post(`/api/v1/ai/itineraries/${preview.body.data.proposalId}/apply`)
      .set(await auth(OTHER))
      .send({});
    expect(res.status).toBe(410);
    expect(insertTripTx).not.toHaveBeenCalled();
  });
});

describe('city suggestions for a country', () => {
  it('keeps catalog cities only and fits the trip length', async () => {
    nextAnswer = {
      suggestions: [
        { citySlug: 'izmir', days: 2, reason: 'A port city on the Aegean.' },
        { citySlug: 'atlantis', days: 1, reason: 'Invented' },
        { citySlug: 'selcuk', days: 5, reason: 'Near Ephesus.' },
      ],
      notes: [],
    };
    const res = await request(app)
      .post('/api/v1/ai/city-suggestions')
      .set(await auth())
      .send({ countryCode: 'tr', startDate: '2027-05-01', endDate: '2027-05-03' });
    expect(res.status).toBe(200);
    expect(res.body.data.suggestions.map((s: { city: { slug: string }; days: number }) => [s.city.slug, s.days])).toEqual([
      ['izmir', 2],
      ['selcuk', 1],
    ]);
    expect(res.body.data.legs[0].straightLineKm).toBeGreaterThan(40);
    expect(res.body.data.skipped).toHaveLength(1);
  });

  it('answers 404 for an unknown country', async () => {
    const res = await request(app)
      .post('/api/v1/ai/city-suggestions')
      .set(await auth())
      .send({ countryCode: 'ZZ', startDate: '2027-05-01', endDate: '2027-05-03' });
    expect(res.status).toBe(404);
  });
});

describe('trip chat', () => {
  const chat = async (headers: Record<string, string>, content = 'Plan it') =>
    request(app).post(`/api/v1/trips/${TRIP_ID}/ai/chat`).set(headers).send({ messages: [{ role: 'user', content }] });
  const apply = (headers: Record<string, string>, proposalId: string, body: object = {}) =>
    request(app).post(`/api/v1/trips/${TRIP_ID}/ai/proposals/${proposalId}/apply`).set(headers).send(body);

  const ADD_MUSEUM = { type: 'add_stop', ref: 'P3', dayNumber: 1, toPosition: 1, startTime: '10:00', note: 'Before lunch.' };
  const REMOVE_OWN = { type: 'remove_stop', stop: 'S1' };

  it('answers 404 to someone who is not on the trip', async () => {
    db.role = null;
    const res = await chat(await auth(OTHER));
    expect(res.status).toBe(404);
    expect(generateStructured).not.toHaveBeenCalled();
  });

  it('gives viewers answers but no proposals', async () => {
    db.role = 'VIEWER';
    nextAnswer = { reply: 'You could add the museum.', impractical: null, operations: [ADD_MUSEUM] };
    const res = await chat(await auth());
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ readOnly: true, proposal: null });
  });

  it('proposes validated changes and applies them only when asked', async () => {
    nextAnswer = {
      reply: 'I added the museum and moved the Clock Tower.',
      impractical: null,
      operations: [
        ADD_MUSEUM,
        { type: 'move_stop', stop: 'S2', toDayNumber: 1, toPosition: null },
        { type: 'add_stop', ref: 'P1', dayNumber: 2, toPosition: null, startTime: null, note: '' }, // already in the trip
        { type: 'add_stop', ref: 'P777', dayNumber: 1, toPosition: null, startTime: null, note: '' }, // not real
        { type: 'move_stop', stop: 'S9', toDayNumber: 1, toPosition: null }, // no such stop
        { type: 'add_days', count: 1 },
      ],
    };
    const headers = await auth();
    const res = await chat(headers);
    expect(res.status).toBe(200);
    const { proposal, skipped } = res.body.data;
    expect(skipped).toHaveLength(3);
    expect(proposal.changes.map((c: { kind: string }) => c.kind)).toEqual(['add', 'move', 'add_days']);
    expect(proposal.requiresConfirmation).toBe(false);
    expect(proposal.newEndDate).toBe('2027-05-03');
    expect(proposal.days[0].stops.map((s: { name: string }) => s.name)).toEqual([
      'İzmir Archaeology Museum',
      'Breakfast by the sea',
      'Clock Tower',
    ]);
    // Nothing is written by the chat itself.
    expect(db.executed).toEqual([]);

    const applied = await apply(headers, proposal.proposalId);
    expect(applied.status).toBe(200);
    expect(db.endDate).toBe('2027-05-03');
    const day1 = db.stops.filter((s) => s.dayNumber === 1).sort((a, b) => a.position - b.position);
    expect(day1.map((s) => s.name)).toEqual(['İzmir Archaeology Museum', 'Breakfast by the sea', 'Clock Tower']);
    expect(day1[0]).toMatchObject({ latitude: 38.4135, startTime: '10:00', destinationId: 'link-izmir' });
    expect(applied.body.data.days).toHaveLength(3);
  });

  it('never shows internal reference codes in the reply, its warning or new stop notes', async () => {
    nextAnswer = {
      reply: 'I added P3 before S2, and F1 for a snack.',
      impractical: 'P4 is a restaurant, not a museum.',
      operations: [{ ...ADD_MUSEUM, note: 'P3 İzmir Archaeology Museum opens at 08:30; allow 2 hours.' }],
    };
    const headers = await auth();
    const res = await chat(headers);
    expect(res.status).toBe(200);
    expect(res.body.data.reply).toBe('I added İzmir Archaeology Museum before Clock Tower, and Boyoz for a snack.');
    expect(res.body.data.impractical).toBe('Sakız is a restaurant, not a museum.');

    const applied = await apply(headers, res.body.data.proposal.proposalId);
    expect(applied.status).toBe(200);
    const added = db.stops.find((stop) => stop.name === 'İzmir Archaeology Museum')!;
    expect(added.note).toContain('İzmir Archaeology Museum opens at 08:30; allow 2 hours.');
    expect(added.note).not.toMatch(/\b[PFS]\d+\b/);
    // The traveller's own stops are untouched.
    expect(db.stops.find((stop) => stop.name === 'Breakfast by the sea')).toMatchObject({ note: 'My own plan', startTime: '09:00' });
  });

  it('needs an explicit confirmation before removing the traveller’s stops', async () => {
    nextAnswer = { reply: 'I replaced breakfast with the museum.', impractical: null, operations: [REMOVE_OWN, ADD_MUSEUM] };
    const headers = await auth();
    const { proposal } = (await chat(headers)).body.data;
    expect(proposal.requiresConfirmation).toBe(true);
    expect(proposal.removals).toEqual([{ id: '11111111-1111-4111-8111-111111111111', name: 'Breakfast by the sea', dayNumber: 1 }]);

    const refused = await apply(headers, proposal.proposalId);
    expect(refused.status).toBe(409);
    expect(refused.body.code).toBe('CONFIRMATION_REQUIRED');
    expect(db.stops.some((s) => s.name === 'Breakfast by the sea')).toBe(true);

    const confirmed = await apply(headers, proposal.proposalId, { confirmRemovals: true });
    expect(confirmed.status).toBe(200);
    expect(db.stops.some((s) => s.name === 'Breakfast by the sea')).toBe(false);
  });

  it('refuses a proposal when the trip changed meanwhile (concurrent edit)', async () => {
    nextAnswer = { reply: 'Added.', impractical: null, operations: [ADD_MUSEUM] };
    const headers = await auth();
    const { proposal } = (await chat(headers)).body.data;
    db.version++; // someone else edited the trip
    const res = await apply(headers, proposal.proposalId);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('PROPOSAL_STALE');
    expect(insertStopTx).not.toHaveBeenCalled();
    // A stale proposal is gone for good.
    expect((await apply(headers, proposal.proposalId)).status).toBe(410);
  });

  it('applies the first of two proposals and refuses the second, which is now stale', async () => {
    const headers = await auth();
    nextAnswer = { reply: 'Added.', impractical: null, operations: [ADD_MUSEUM] };
    const first = (await chat(headers)).body.data.proposal;
    nextAnswer = { reply: 'Moved.', impractical: null, operations: [{ type: 'set_time', stop: 'S2', startTime: '15:00' }] };
    const second = (await chat(headers)).body.data.proposal;
    expect((await apply(headers, first.proposalId)).status).toBe(200);
    expect((await apply(headers, second.proposalId)).status).toBe(409);
  });

  it('runs one apply for simultaneous repeats of the same proposal', async () => {
    nextAnswer = { reply: 'Added.', impractical: null, operations: [ADD_MUSEUM] };
    const headers = await auth();
    const { proposal } = (await chat(headers)).body.data;
    const results = await Promise.all([apply(headers, proposal.proposalId), apply(headers, proposal.proposalId)]);
    expect(results.map((r) => r.status)).toEqual([200, 200]);
    expect(insertStopTx).toHaveBeenCalledTimes(1);
  });

  it('re-checks the role when applying', async () => {
    nextAnswer = { reply: 'Added.', impractical: null, operations: [ADD_MUSEUM] };
    const headers = await auth();
    const { proposal } = (await chat(headers)).body.data;
    db.role = 'VIEWER'; // demoted after the chat
    const res = await apply(headers, proposal.proposalId);
    expect(res.status).toBe(403);
    expect(insertStopTx).not.toHaveBeenCalled();
  });

  it('explains impractical requests without proposing changes', async () => {
    nextAnswer = { reply: 'Ephesus is not near this trip’s cities.', impractical: 'Ephesus is not among the places near İzmir.', operations: [] };
    const res = await chat(await auth(), 'Add Ephesus to the first day');
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ proposal: null, impractical: 'Ephesus is not among the places near İzmir.' });
  });
});

describe('complete itinerary for a saved trip', () => {
  // Its own user, so these model calls do not count against the other tests' rate limit.
  const PLANNER = '6f1c2a4e-8b3d-4c5e-9f00-1a2b3c4d5e61';
  const plan = (headers: Record<string, string>, body: object = {}) =>
    request(app).post(`/api/v1/trips/${TRIP_ID}/ai/itinerary`).set(headers).send(body);
  const apply = (headers: Record<string, string>, proposalId: string, body: object = {}) =>
    request(app).post(`/api/v1/trips/${TRIP_ID}/ai/proposals/${proposalId}/apply`).set(headers).send(body);
  // İzmir only (the trip's one city): P1-P3 sights, P4 Sakız (restaurant), F1 Boyoz.
  const TRIP_PLAN = {
    tripName: 'Something else',
    days: [
      { dayNumber: 1, citySlug: 'izmir', theme: 'Old town', stops: [
        { ref: 'P1', startTime: '09:30', note: 'Start early at the square.' },
        { ref: 'P4', startTime: '13:00', note: 'Lunch near the bay.' },
        { ref: 'P99', startTime: '15:00', note: 'Invented place' },
      ] },
      { dayNumber: 2, citySlug: 'izmir', theme: 'Museums', stops: [
        { ref: 'P3', startTime: '10:00', note: 'Allow time for the collection.' },
        { ref: 'F1', startTime: '19:30', note: 'Try it warm.' },
      ] },
    ],
    notes: ['Check opening times before you go.'],
  };

  beforeEach(() => {
    clearItineraryCache();
    db.stops = [];
    nextAnswer = TRIP_PLAN;
  });

  it('plans every day of an empty trip with verified places and saves it only when applied', async () => {
    const headers = await auth(PLANNER);
    const res = await plan(headers);
    expect(res.status).toBe(200);
    const { proposal, draft, skipped, reused } = res.body.data;
    expect(reused).toBe(false);
    expect(proposal.requiresConfirmation).toBe(false);
    expect(proposal.removals).toEqual([]);
    expect(proposal.days.map((day: { stops: { name: string }[] }) => day.stops.map((stop) => stop.name))).toEqual([
      ['Clock Tower', 'Sakız'],
      ['İzmir Archaeology Museum', 'Boyoz'],
    ]);
    expect(draft).toMatchObject({ name: 'Aegean weekend', startDate: '2027-05-01', endDate: '2027-05-02' });
    expect(draft.days[0]).toMatchObject({ theme: 'Old town', citySlug: 'izmir' });
    expect(skipped.some((reason: string) => reason.includes('not among the verified places'))).toBe(true);
    // The planner gets the trip's dates and the morning / afternoon / evening instruction.
    const content = generateStructured.mock.calls[0]![0] as unknown as { messages: { content: string }[] };
    expect(content.messages[0]!.content).toContain('2027-05-01 to 2027-05-02');
    for (const line of TRIP_ITINERARY_INSTRUCTIONS) expect(content.messages[0]!.content).toContain(line);
    // Nothing is written until the traveller applies it.
    expect(db.executed).toEqual([]);
    expect(insertStopTx).not.toHaveBeenCalled();

    const applied = await apply(headers, proposal.proposalId);
    expect(applied.status).toBe(200);
    const saved = db.stops.sort((a, b) => a.dayNumber - b.dayNumber || a.position - b.position);
    expect(saved.map((stop) => [stop.dayNumber, stop.name, stop.startTime])).toEqual([
      [1, 'Clock Tower', '09:30'],
      [1, 'Sakız', '13:00'],
      [2, 'İzmir Archaeology Museum', '10:00'],
      [2, 'Boyoz', '19:30'],
    ]);
    expect(saved.every((stop) => stop.destinationId === 'link-izmir')).toBe(true);
    expect(saved[0]!.note).toContain('Suggested by Triply AI');
    expect(saved[0]!.note).not.toMatch(/\b[PFS]\d+\b/);
  });

  it('refuses to replace planned stops unless asked, without calling the model', async () => {
    db.stops = [
      { id: '11111111-1111-4111-8111-111111111111', dayNumber: 1, position: 0, name: 'Breakfast by the sea', startTime: '09:00', latitude: null, longitude: null, note: 'My own plan', destinationId: 'link-izmir' },
    ];
    const res = await plan(await auth(PLANNER));
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('ITINERARY_EXISTS');
    expect(generateStructured).not.toHaveBeenCalled();
  });

  it('regenerates over planned stops only after the removal is confirmed', async () => {
    db.stops = [
      { id: '11111111-1111-4111-8111-111111111111', dayNumber: 1, position: 0, name: 'Breakfast by the sea', startTime: '09:00', latitude: null, longitude: null, note: 'My own plan', destinationId: 'link-izmir' },
    ];
    const headers = await auth(PLANNER);
    const { proposal } = (await plan(headers, { replace: true })).body.data;
    expect(proposal.requiresConfirmation).toBe(true);
    expect(proposal.removals).toEqual([{ id: '11111111-1111-4111-8111-111111111111', name: 'Breakfast by the sea', dayNumber: 1 }]);
    expect(proposal.changes[0]).toMatchObject({ kind: 'remove', dayNumber: null });

    const refused = await apply(headers, proposal.proposalId);
    expect(refused.status).toBe(409);
    expect(refused.body.code).toBe('CONFIRMATION_REQUIRED');
    expect(db.stops.map((stop) => stop.name)).toEqual(['Breakfast by the sea']);

    db.executed = [];
    const confirmed = await apply(headers, proposal.proposalId, { confirmRemovals: true });
    expect(confirmed.status).toBe(200);
    expect(db.stops.map((stop) => stop.name).sort()).toEqual(['Boyoz', 'Clock Tower', 'Sakız', 'İzmir Archaeology Museum'].sort());
    // A whole plan is saved in a fixed number of statements (one delete, one insert batch, one
    // position update), not one per stop, so it fits the transaction time limit on a slow link.
    expect(insertStopsTx).toHaveBeenCalledTimes(1);
    expect(db.executed.filter((sql) => sql.includes('DELETE FROM trip_stops'))).toHaveLength(1);
    expect(db.executed.filter((sql) => sql.includes('SET position'))).toHaveLength(1);
  });

  it('lets only owners and editors plan, and hides trips from non-members', async () => {
    db.role = 'VIEWER';
    const viewer = await plan(await auth(PLANNER));
    expect(viewer.status).toBe(403);
    expect(viewer.body.code).toBe('FORBIDDEN');
    db.role = null;
    expect((await plan(await auth(OTHER))).status).toBe(404);
    expect(generateStructured).not.toHaveBeenCalled();
  });

  it('explains trips it cannot plan: no cities, too long, no AI configured', async () => {
    const headers = await auth(PLANNER);
    db.noCities = true;
    const noCities = await plan(headers);
    expect(noCities.status).toBe(422);
    expect(noCities.body.code).toBe('TRIP_HAS_NO_CITIES');

    db.noCities = false;
    db.endDate = '2027-05-25';
    const tooLong = await plan(headers);
    expect(tooLong.status).toBe(422);
    expect(tooLong.body.code).toBe('TRIP_TOO_LONG');
    expect(generateStructured).not.toHaveBeenCalled();

    db.endDate = '2027-05-02';
    setAiProviderForTests(null);
    env.ANTHROPIC_API_KEY = undefined;
    env.GEMINI_API_KEY = undefined;
    const notConfigured = await plan(headers);
    expect(notConfigured.status).toBe(503);
    expect(notConfigured.body.code).toBe('SERVICE_NOT_CONFIGURED');
    expect(insertStopTx).not.toHaveBeenCalled();
  });

  it('rejects unknown fields and invalid preferences before calling the model', async () => {
    const headers = await auth(PLANNER);
    expect((await plan(headers, { replace: 'yes' })).status).toBe(400);
    expect((await plan(headers, { preferences: { pace: 'sprint' } })).status).toBe(400);
    expect((await plan(headers, { stops: [] })).status).toBe(400);
    expect((await plan(headers, { previousProposalId: 'nope' })).status).toBe(400);
    expect(generateStructured).not.toHaveBeenCalled();
  });

  it('answers a repeated or simultaneous identical request with the same open preview', async () => {
    const headers = await auth(PLANNER);
    const [first, second] = await Promise.all([plan(headers), plan(headers)]);
    expect(generateStructured).toHaveBeenCalledTimes(1);
    expect(second.body.data.proposal.proposalId).toBe(first.body.data.proposal.proposalId);

    const again = await plan(headers);
    expect(again.body.data.reused).toBe(true);
    expect(again.body.data.proposal.proposalId).toBe(first.body.data.proposal.proposalId);
    expect(generateStructured).toHaveBeenCalledTimes(1);

    // Different preferences are a different request.
    await plan(headers, { preferences: { pace: 'relaxed' } });
    expect(generateStructured).toHaveBeenCalledTimes(2);
  });

  it('makes a fresh plan when regenerating, and the replaced preview can no longer be applied', async () => {
    const headers = await auth(PLANNER);
    const first = (await plan(headers)).body.data.proposal;
    const fresh = (await plan(headers, { previousProposalId: first.proposalId })).body.data;
    expect(generateStructured).toHaveBeenCalledTimes(2);
    expect(fresh.reused).toBe(false);
    expect(fresh.proposal.proposalId).not.toBe(first.proposalId);
    const old = await apply(headers, first.proposalId);
    expect(old.status).toBe(410);
    expect(old.body.code).toBe('PROPOSAL_EXPIRED');
    expect((await apply(headers, fresh.proposal.proposalId)).status).toBe(200);
  });

  it('keeps the preview being regenerated applicable when regenerating fails, and replaces it once a retry succeeds', async () => {
    const headers = await auth(PLANNER);
    const first = (await plan(headers)).body.data.proposal;

    // Regenerate fails (the AI provider is busy): an error, and the plan on screen stays valid.
    generateStructured.mockRejectedValueOnce(new AppError('Triply AI is unavailable right now.', 503, 'AI_UNAVAILABLE'));
    const failed = await plan(headers, { previousProposalId: first.proposalId });
    expect(failed.status).toBe(503);
    expect(failed.body.code).toBe('AI_UNAVAILABLE');
    expect(db.executed).toEqual([]);

    // Retrying makes a fresh plan (not the preview it replaces), and only then retires the old one.
    const retry = (await plan(headers, { previousProposalId: first.proposalId })).body.data;
    expect(generateStructured).toHaveBeenCalledTimes(3);
    expect(retry.reused).toBe(false);
    expect(retry.proposal.proposalId).not.toBe(first.proposalId);
    expect((await apply(headers, first.proposalId)).status).toBe(410);
    expect((await apply(headers, retry.proposal.proposalId)).status).toBe(200);
  });

  it('can still save the previous preview after a failed regenerate', async () => {
    const headers = await auth(PLANNER);
    const first = (await plan(headers)).body.data.proposal;
    generateStructured.mockRejectedValueOnce(new AppError('Triply AI is unavailable right now.', 503, 'AI_UNAVAILABLE'));
    expect((await plan(headers, { previousProposalId: first.proposalId })).status).toBe(503);
    const saved = await apply(headers, first.proposalId);
    expect(saved.status).toBe(200);
    expect(db.stops.map((stop) => stop.name).sort()).toEqual(['Boyoz', 'Clock Tower', 'Sakız', 'İzmir Archaeology Museum'].sort());
  });

  it('does not answer again after the trip changed, and refuses a stale preview', async () => {
    const headers = await auth(PLANNER);
    const first = (await plan(headers)).body.data.proposal;
    db.version++; // someone edited the trip meanwhile
    const stale = await apply(headers, first.proposalId);
    expect(stale.status).toBe(409);
    expect(stale.body.code).toBe('PROPOSAL_STALE');
    const next = (await plan(headers)).body.data;
    expect(next.reused).toBe(false);
    expect(generateStructured).toHaveBeenCalledTimes(2);
  });

  it('does not let another user discard or apply someone else’s preview', async () => {
    const first = (await plan(await auth(PLANNER))).body.data.proposal;
    const other = await plan(await auth(OTHER), { previousProposalId: first.proposalId });
    expect(other.status).toBe(200);
    expect((await apply(await auth(OTHER), first.proposalId)).status).toBe(410);
    expect((await apply(await auth(PLANNER), first.proposalId)).status).toBe(200);
  });
});

describe('model responses and provider errors', () => {
  const schema = assistantOutputSchema;
  const text = (value: string) => [{ type: 'text' as const, text: value, citations: null }];

  it('reads a finished structured answer', () => {
    const answer = readStructuredResponse(schema, {
      stop_reason: 'end_turn',
      content: text(JSON.stringify({ reply: 'Hi', impractical: null, operations: [] })),
    } as never);
    expect(answer.reply).toBe('Hi');
  });

  it('maps refusals, truncation and schema failures to safe errors', () => {
    const run = (stop_reason: string, body = '{}') => () =>
      readStructuredResponse(schema, { stop_reason, content: text(body) } as never);
    expect(run('refusal')).toThrow(expect.objectContaining({ code: 'AI_REFUSED', statusCode: 422 }));
    expect(run('max_tokens')).toThrow(expect.objectContaining({ code: 'AI_INVALID_OUTPUT' }));
    expect(run('schema_enforcement_failed')).toThrow(expect.objectContaining({ code: 'AI_INVALID_OUTPUT' }));
    expect(run('end_turn', '{"reply": 3}')).toThrow(expect.objectContaining({ code: 'AI_INVALID_OUTPUT' }));
  });

  it('maps SDK errors without leaking details', () => {
    const headers = new Headers();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(describeProviderError(new Anthropic.RateLimitError(429, undefined, 'slow down', headers))).toMatchObject({ statusCode: 503, code: 'AI_UNAVAILABLE' });
    expect(describeProviderError(new Anthropic.AuthenticationError(401, undefined, 'bad key', headers))).toMatchObject({ statusCode: 503, code: 'SERVICE_NOT_CONFIGURED' });
    expect(describeProviderError(new Anthropic.InternalServerError(529, undefined, 'overloaded', headers))).toMatchObject({ code: 'AI_UNAVAILABLE' });
    expect(describeProviderError(new Anthropic.APIConnectionTimeoutError())).toMatchObject({ code: 'AI_UNAVAILABLE' });
    expect(describeProviderError(new Error('socket hang up')).message).not.toContain('socket');
    vi.restoreAllMocks();
  });
});

describe('proposal store', () => {
  it('expires proposals and keeps them private to their user', async () => {
    let now = 0;
    const store = new ProposalStore<string, string>(() => now);
    const { proposalId } = store.put('u1', 'payload');
    await expect(store.apply(proposalId, 'u2', async () => 'x')).rejects.toMatchObject({ code: 'PROPOSAL_EXPIRED' });
    now = 31 * 60 * 1000;
    await expect(store.apply(proposalId, 'u1', async () => 'x')).rejects.toMatchObject({ code: 'PROPOSAL_EXPIRED' });
  });

  it('lets a failed apply be retried', async () => {
    const store = new ProposalStore<string, string>();
    const { proposalId } = store.put('u1', 'payload');
    await expect(store.apply(proposalId, 'u1', () => { throw new Error('boom'); })).rejects.toThrow('boom');
    await expect(store.apply(proposalId, 'u1', async (p) => `${p}!`)).resolves.toBe('payload!');
  });
});

describe('rate limit', () => {
  it('limits Triply AI calls per user', async () => {
    const headers = await auth('6f1c2a4e-8b3d-4c5e-9f00-1a2b3c4d5e99');
    const statuses: number[] = [];
    for (let i = 0; i <= env.AI_RATE_LIMIT_MAX; i++) {
      // Invalid bodies: counted by the limiter, never sent to the model.
      statuses.push((await request(app).post('/api/v1/ai/itineraries').set(headers).send({})).status);
    }
    expect(statuses.slice(0, -1).every((status) => status === 400)).toBe(true);
    expect(statuses.at(-1)).toBe(429);
  });
});
