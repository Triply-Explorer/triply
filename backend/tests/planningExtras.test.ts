/**
 * Offline tests for the route suggestion, place search and country guide. The database and
 * Geoapify are mocked; the full flows run against PostgreSQL in
 * tests/integration/planningExtras.db.test.ts.
 */
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const findUnique = vi.hoisted(() => vi.fn());
const queryRaw = vi.hoisted(() => vi.fn());
vi.mock('../src/config/database.js', () => ({
  prisma: { $queryRaw: queryRaw, user: { findUnique }, city: { findUnique } },
  disconnectDatabase: vi.fn(),
}));

const { app } = await import('../src/app.js');
const { env } = await import('../src/config/env.js');
const { signAccessToken } = await import('../src/auth/tokens.js');
const { distanceKm, suggestRoute, EXACT_LIMIT } = await import('../src/services/routeSuggestion.service.js');
const { clearPlaceSearchCache } = await import('../src/services/placeSearch.service.js');
const { buildAutocompleteUrl } = await import('../src/integrations/geoapify/geoapify.client.js');

const USER_ID = '6f1c2a4e-8b3d-4c5e-9f00-1a2b3c4d5e6f';
const fetchMock = vi.fn<typeof fetch>();
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

async function signedIn() {
  findUnique.mockResolvedValue({ tokenVersion: 0, latitude: 38.41273, longitude: 27.13838 });
  return { Authorization: `Bearer ${await signAccessToken({ userId: USER_ID, tokenVersion: 0 })}` };
}

beforeEach(() => {
  findUnique.mockReset();
  queryRaw.mockReset();
  fetchMock.mockReset();
  clearPlaceSearchCache();
  vi.stubGlobal('fetch', fetchMock);
  env.GEOAPIFY_API_KEY = 'test-geoapify-key';
});
afterEach(() => {
  vi.unstubAllGlobals();
  env.GEOAPIFY_API_KEY = undefined;
});

const city = (id: string, latitude: number, longitude: number) => ({ id, cityId: id, latitude, longitude });
const ISTANBUL = city('istanbul', 41.0082, 28.9784);
const ROME = city('rome', 41.9028, 12.4964);
const PARIS = city('paris', 48.8566, 2.3522);
const ATHENS = city('athens', 37.9838, 23.7275);
const LONDON = city('london', 51.5072, -0.1276);

describe('route suggestion', () => {
  it('measures great-circle distances', () => {
    expect(distanceKm(ISTANBUL, ISTANBUL)).toBe(0);
    expect(distanceKm(PARIS, LONDON)).toBeGreaterThan(330);
    expect(distanceKm(PARIS, LONDON)).toBeLessThan(350);
  });

  it('keeps the first city and finds the shortest order', () => {
    // Istanbul → Paris → Athens → Rome zigzags; Istanbul → Athens → Rome → Paris does not.
    const result = suggestRoute([ISTANBUL, PARIS, ATHENS, ROME]);
    expect(result.method).toBe('exact');
    expect(result.suggested.order).toEqual(['istanbul', 'athens', 'rome', 'paris']);
    expect(result.suggested.order[0]).toBe('istanbul');
    expect(result.savingKm).toBeGreaterThan(1000);
    expect(result.alreadyBest).toBe(false);
    expect(result.suggested.legs.map((leg) => [leg.from, leg.to])).toEqual([
      ['istanbul', 'athens'],
      ['athens', 'rome'],
      ['rome', 'paris'],
    ]);
    const sum = result.suggested.legs.reduce((total, leg) => total + leg.distanceKm, 0);
    expect(Math.abs(sum - result.suggested.distanceKm)).toBeLessThan(0.5);
  });

  it('says so when the order is already the best', () => {
    const result = suggestRoute([ISTANBUL, ATHENS, ROME, PARIS, LONDON]);
    expect(result.alreadyBest).toBe(true);
    expect(result.savingKm).toBe(0);
    expect(result.suggested.order).toEqual(result.current.order);
  });

  it('handles empty, one-city and two-city trips', () => {
    expect(suggestRoute([]).suggested).toEqual({ order: [], distanceKm: 0, legs: [] });
    expect(suggestRoute([ROME]).suggested.order).toEqual(['rome']);
    expect(suggestRoute([ROME, PARIS]).alreadyBest).toBe(true);
  });

  it('never suggests a longer route, also with the heuristic for many cities', () => {
    let seed = 7;
    const random = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
    for (let run = 0; run < 20; run += 1) {
      const points = Array.from({ length: EXACT_LIMIT + 3 }, (_, i) => city(`c${i}`, 35 + random() * 20, -5 + random() * 40));
      const result = suggestRoute(points);
      expect(result.method).toBe('heuristic');
      expect(result.suggested.order[0]).toBe('c0');
      expect(new Set(result.suggested.order).size).toBe(points.length);
      expect(result.suggested.distanceKm).toBeLessThanOrEqual(result.current.distanceKm);
    }
  });

  it('matches a brute-force check for small random trips', () => {
    let seed = 11;
    const random = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
    const permutations = (items: number[]): number[][] =>
      items.length <= 1 ? [items] : items.flatMap((item, i) => permutations([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [item, ...rest]));
    for (let run = 0; run < 15; run += 1) {
      const points = Array.from({ length: 6 }, (_, i) => city(`p${i}`, random() * 60, random() * 60));
      const length = (order: number[]) => order.slice(1).reduce((total, to, i) => total + distanceKm(points[order[i]!]!, points[to]!), 0);
      const best = Math.min(...permutations([1, 2, 3, 4, 5]).map((rest) => length([0, ...rest])));
      expect(Math.abs(suggestRoute(points).suggested.distanceKm - Math.round(best * 10) / 10)).toBeLessThan(0.11);
    }
  });

  it('requires a Bearer token', async () => {
    const res = await request(app).get('/api/v1/trips/0b9d6f8e-1c2a-4b3d-8e4f-5a6b7c8d9e0f/route-suggestion');
    expect(res.status).toBe(401);
  });
});

describe('place search', () => {
  it('builds the Geoapify autocomplete URL with a proximity bias', () => {
    const url = buildAutocompleteUrl({ text: 'Kemeraltı', limit: 5, near: { latitude: 38.4, longitude: 27.1 } }, 'k');
    expect(url.origin + url.pathname).toBe('https://api.geoapify.com/v1/geocode/autocomplete');
    expect(Object.fromEntries(url.searchParams)).toEqual({ text: 'Kemeraltı', format: 'json', limit: '5', lang: 'en', apiKey: 'k', bias: 'proximity:27.1,38.4' });
  });

  it('requires a Bearer token', async () => {
    expect((await request(app).get('/api/v1/places/search?q=louvre')).status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('returns name, address and coordinates ready for a stop', async () => {
    const auth = await signedIn();
    fetchMock.mockResolvedValue(
      json({
        results: [
          { place_id: 'a1', name: 'Kemeraltı Bazaar', formatted: 'Kemeraltı Bazaar, Konak, Izmir, Türkiye', lat: 38.419, lon: 27.13, result_type: 'amenity', country_code: 'tr' },
          { place_id: 'a2', address_line1: '1. Kordon', address_line2: 'Alsancak, Izmir', lat: 38.43, lon: 27.14, result_type: 'street' },
          { place_id: 'a3', lat: 1, lon: 1 },
        ],
      }),
    );
    const res = await request(app).get('/api/v1/places/search?q=kemeralti&near=izmir&limit=3').set(auth);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([
      { id: 'a1', name: 'Kemeraltı Bazaar', address: 'Kemeraltı Bazaar, Konak, Izmir, Türkiye', latitude: 38.419, longitude: 27.13, type: 'amenity', countryCode: 'TR' },
      { id: 'a2', name: '1. Kordon', address: 'Alsancak, Izmir', latitude: 38.43, longitude: 27.14, type: 'street', countryCode: null },
    ]);
    expect(res.body.meta.attribution[0].text).toBe('© OpenStreetMap contributors');
    const called = new URL(String(fetchMock.mock.calls[0]![0]));
    expect(called.searchParams.get('bias')).toBe('proximity:27.13838,38.41273');
    // Cached: the same search does not call Geoapify again.
    await request(app).get('/api/v1/places/search?q=kemeralti&near=izmir&limit=3').set(auth);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['q missing', ''],
    ['q too short', '?q=a'],
    ['a bad near', '?q=louvre&near=Paris!'],
    ['limit 11', '?q=louvre&limit=11'],
  ])('rejects %s with 400', async (_label, query) => {
    const res = await request(app).get(`/api/v1/places/search${query}`).set(await signedIn());
    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('answers 503 without a key and 404 for an unknown near city', async () => {
    const auth = await signedIn();
    env.GEOAPIFY_API_KEY = undefined;
    expect((await request(app).get('/api/v1/places/search?q=louvre').set(auth)).status).toBe(503);
    findUnique.mockImplementation(async (args: { where: Record<string, unknown> }) => ('slug' in args.where ? null : { tokenVersion: 0 }));
    env.GEOAPIFY_API_KEY = 'test-geoapify-key';
    const unknown = await request(app).get('/api/v1/places/search?q=louvre&near=atlantis').set(auth);
    expect(unknown.status).toBe(404);
    expect(unknown.body.code).toBe('DESTINATION_NOT_FOUND');
  });

  it('answers 502 when Geoapify sends something unexpected', async () => {
    fetchMock.mockResolvedValue(json({ unexpected: true }));
    const res = await request(app).get('/api/v1/places/search?q=louvre').set(await signedIn());
    expect(res.status).toBe(502);
  });
});

describe('country guide', () => {
  it('validates the code and answers 404 for an unknown country', async () => {
    expect((await request(app).get('/api/v1/countries/TUR')).status).toBe(400);
    queryRaw.mockResolvedValueOnce([]);
    const res = await request(app).get('/api/v1/countries/zz');
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('COUNTRY_NOT_FOUND');
  });
});
