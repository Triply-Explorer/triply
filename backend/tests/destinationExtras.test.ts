import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { app } from '../src/app.js';
import { env } from '../src/config/env.js';
import { Prisma } from '../src/generated/prisma/client.js';
import { clearRatesCache } from '../src/services/currency.service.js';
import { clearImagesCache } from '../src/services/images.service.js';
import { clearPlacesCache } from '../src/services/places.service.js';
import { localTime } from '../src/services/time.service.js';
import { countryCodesForAlias } from '../src/utils/countryAliases.js';
import { generateCitySlug } from '../src/utils/slug.js';

const findUnique = vi.hoisted(() => vi.fn());
const queryRaw = vi.hoisted(() => vi.fn());
vi.mock('../src/config/database.js', () => ({
  prisma: { $queryRaw: queryRaw, city: { findUnique } },
  disconnectDatabase: vi.fn(),
}));

const fetchMock = vi.fn<typeof fetch>();
function sqlOf(call: number): { sql: string; values: unknown[] } {
  const [strings, ...values] = queryRaw.mock.calls[call] as [TemplateStringsArray, ...unknown[]];
  const query = Prisma.sql(strings, ...values);
  return { sql: query.sql.replace(/\s+/g, ' '), values: query.values };
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const IZMIR = { slug: 'izmir', name: 'Izmir', latitude: 38.41273, longitude: 27.13838, timezone: 'Europe/Istanbul', country: { name: 'Türkiye' } };

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  clearImagesCache();
  clearPlacesCache();
  clearRatesCache();
  findUnique.mockReset().mockResolvedValue(IZMIR);
  queryRaw.mockReset();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  env.UNSPLASH_ACCESS_KEY = 'test-unsplash-key';
  env.GEOAPIFY_API_KEY = 'test-geoapify-key';
});
afterEach(() => {
  vi.unstubAllGlobals();
  warn.mockRestore();
  env.UNSPLASH_ACCESS_KEY = undefined;
  env.GEOAPIFY_API_KEY = undefined;
});

function photo(i: number, overrides: Record<string, unknown> = {}) {
  return {
    id: `p${i}`, width: 4000, height: 2667, color: '#a0b0c0', blur_hash: 'LKO2?U%2Tw=w', description: null,
    alt_description: i === 1 ? null : 'clock tower in a city square',
    urls: { raw: 'https://images.unsplash.com/photo-1?ixid=x', regular: `https://images.unsplash.com/photo-${i}?ixid=x&w=1080`, small: `https://images.unsplash.com/photo-${i}?ixid=x&w=400` },
    links: { html: `https://unsplash.com/photos/p${i}`, download_location: `https://api.unsplash.com/photos/p${i}/download?ixid=x` },
    user: { name: 'Jane Doe', username: 'jane', links: { html: 'https://unsplash.com/@jane' } },
    ...overrides,
  };
}

describe('GET /destinations/:slug/images', () => {
  it('returns up to 5 hotlinked photos with alt text and photographer attribution', async () => {
    fetchMock.mockResolvedValue(json({ total: 7, results: [1, 2, 3, 4, 5, 6].map((i) => photo(i)) }));

    const res = await request(app).get('/api/v1/destinations/izmir/images');

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(5);
    expect(res.body.data[0]).toEqual({
      id: 'p1', provider: 'unsplash',
      url: 'https://images.unsplash.com/photo-1?ixid=x&w=1080', thumbnailUrl: 'https://images.unsplash.com/photo-1?ixid=x&w=400',
      altText: 'Izmir, Türkiye', width: 4000, height: 2667, color: '#a0b0c0', blurHash: 'LKO2?U%2Tw=w',
      attribution: 'Photo by Jane Doe on Unsplash', license: 'Unsplash License',
      sourceUrl: 'https://unsplash.com/photos/p1?utm_source=triply&utm_medium=referral',
      photographer: { name: 'Jane Doe', username: 'jane', profileUrl: 'https://unsplash.com/@jane?utm_source=triply&utm_medium=referral' },
    });
    expect(res.body.data[1].altText).toBe('Clock tower in a city square');
    expect(res.body.meta.unsplash).toBe('ok');
    expect(res.body.meta.attribution[0]).toMatchObject({ provider: 'Unsplash', licenseUrl: 'https://unsplash.com/license' });

    const [url, init] = fetchMock.mock.calls[0]!;
    const u = new URL(String(url));
    expect(u.origin + u.pathname).toBe('https://api.unsplash.com/search/photos');
    expect(Object.fromEntries(u.searchParams)).toMatchObject({ query: 'Izmir Türkiye', per_page: '5', orientation: 'landscape', content_filter: 'high' });
    expect(String(url)).not.toContain('test-unsplash-key');
    expect((init?.headers as Record<string, string>).Authorization).toBe('Client-ID test-unsplash-key');
    expect((init?.headers as Record<string, string>)['Accept-Version']).toBe('v1');
  });

  it('caches results per city', async () => {
    fetchMock.mockResolvedValue(json({ total: 1, results: [photo(1)] }));
    await request(app).get('/api/v1/destinations/izmir/images');
    await request(app).get('/api/v1/destinations/izmir/images');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('answers an empty list without a key and never calls Unsplash', async () => {
    env.UNSPLASH_ACCESS_KEY = undefined;
    const res = await request(app).get('/api/v1/destinations/izmir/images');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: [], meta: { unsplash: 'not_configured', attribution: [] } });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ['rate limit', () => json({ errors: ['Rate Limit Exceeded'] }, 403)],
    ['429', () => json({}, 429)],
    ['non-Unsplash image host', () => json({ total: 1, results: [photo(1, { urls: { regular: 'https://evil.example/x', small: 'https://evil.example/y' } })] })],
    ['network error', () => Promise.reject(new TypeError('fetch failed'))],
  ])('degrades to an empty list on %s and does not cache the failure', async (_name, make) => {
    fetchMock.mockImplementationOnce(make as unknown as () => Promise<Response>);
    const res = await request(app).get('/api/v1/destinations/izmir/images');
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);
    expect(res.body.meta.unsplash).toBe('unavailable');

    fetchMock.mockResolvedValue(json({ total: 1, results: [photo(1)] }));
    expect((await request(app).get('/api/v1/destinations/izmir/images')).body.data).toHaveLength(1);
  });

  it('answers 404 for unknown destinations', async () => {
    findUnique.mockResolvedValue(null);
    expect((await request(app).get('/api/v1/destinations/nowhere/images')).body.code).toBe('DESTINATION_NOT_FOUND');
    expect((await request(app).get('/api/v1/destinations/Bad_Slug/images')).status).toBe(404);
  });
});

function feature(name: string | undefined, categories: string[], distance: number, id = name ?? 'x') {
  return {
    type: 'Feature',
    properties: { place_id: `id-${id}`, name, categories, lat: 38.42, lon: 27.13, formatted: `${name}, Konak, İzmir`, distance },
    geometry: { type: 'Point', coordinates: [27.13, 38.42] },
  };
}

describe('GET /destinations/:slug/places', () => {
  const collection = {
    type: 'FeatureCollection',
    features: [
      feature('Kemeraltı', ['tourism', 'tourism.attraction'], 900.4),
      feature('Ahmet Piriştina Museum', ['entertainment', 'entertainment.museum', 'tourism.attraction'], 400),
      feature(undefined, ['catering.cafe'], 10),
      feature('Kordon Cafe', ['catering', 'catering.cafe'], 1500),
    ],
  };

  it('maps Geoapify places to Place DTOs, nearest first, with OSM attribution', async () => {
    fetchMock.mockResolvedValue(json(collection));

    const res = await request(app).get('/api/v1/destinations/izmir/places');

    expect(res.status).toBe(200);
    expect(res.body.data.map((p: { name: string }) => p.name)).toEqual(['Ahmet Piriştina Museum', 'Kemeraltı', 'Kordon Cafe']);
    expect(res.body.data[0]).toEqual({
      id: 'id-Ahmet Piriştina Museum', name: 'Ahmet Piriştina Museum', localName: null, category: 'museum', description: null,
      address: 'Ahmet Piriştina Museum, Konak, İzmir', latitude: 38.42, longitude: 27.13, distance: 400,
      source: { provider: 'openstreetmap', attribution: '© OpenStreetMap contributors' },
    });
    expect(res.body.meta).toMatchObject({ categories: ['attraction', 'cafe', 'museum', 'restaurant'], radius: 5000, limit: 20, count: 3 });
    expect(res.body.meta.attribution.map((a: { provider: string }) => a.provider)).toEqual(['OpenStreetMap', 'Geoapify']);

    const u = new URL(String(fetchMock.mock.calls[0]![0]));
    expect(u.origin + u.pathname).toBe('https://api.geoapify.com/v2/places');
    expect(Object.fromEntries(u.searchParams)).toMatchObject({
      categories: 'tourism.attraction,tourism.sights,catering.cafe,entertainment.museum,catering.restaurant',
      filter: 'circle:27.13838,38.41273,5000', bias: 'proximity:27.13838,38.41273', conditions: 'named', limit: '28', lang: 'en', // 8 spare for merged chain branches
    });
  });

  it('prefers the English name and keeps the local one', async () => {
    const tokyo = feature('東京都庁', ['tourism.attraction'], 50);
    (tokyo.properties as Record<string, unknown>).name_international = { en: 'Tokyo Metropolitan Government Building', ja: '東京都庁' };
    fetchMock.mockResolvedValue(json({ type: 'FeatureCollection', features: [tokyo, feature('Kordon Cafe', ['catering.cafe'], 90)] }));
    const res = await request(app).get('/api/v1/destinations/izmir/places');
    expect(res.body.data[0]).toMatchObject({ name: 'Tokyo Metropolitan Government Building', localName: '東京都庁' });
    expect(res.body.data[1]).toMatchObject({ name: 'Kordon Cafe', localName: null });
  });

  it('filters by category, radius and limit', async () => {
    fetchMock.mockResolvedValue(json(collection));
    const res = await request(app).get('/api/v1/destinations/izmir/places?category=Cafe,museum&radius=2000&limit=1');
    expect(res.status).toBe(200);
    expect(res.body.data.map((p: { category: string }) => p.category)).toEqual(['museum']);
    const u = new URL(String(fetchMock.mock.calls[0]![0]));
    expect(u.searchParams.get('categories')).toBe('catering.cafe,entertainment.museum');
    expect(u.searchParams.get('filter')).toBe('circle:27.13838,38.41273,2000');
  });

  it('serves historic places only when asked for, museums first', async () => {
    fetchMock.mockResolvedValue(
      json({
        type: 'FeatureCollection',
        features: [
          feature('Hagia Sophia', ['heritage', 'tourism.sights.place_of_worship.mosque', 'tourism.sights'], 300),
          feature('Topkapı Palace Museum', ['heritage', 'entertainment.museum', 'building.historic'], 500),
          feature('Galata Tower', ['tourism.sights.tower', 'tourism.attraction'], 800),
        ],
      }),
    );
    const res = await request(app).get('/api/v1/destinations/izmir/places?category=historic,museum');
    expect(res.status).toBe(200);
    expect(res.body.data.map((p: { name: string; category: string }) => [p.name, p.category])).toEqual([
      ['Hagia Sophia', 'historic'],
      ['Topkapı Palace Museum', 'museum'],
      ['Galata Tower', 'historic'],
    ]);
    expect(res.body.meta.categories).toEqual(['historic', 'museum']);
    const keys = new URL(String(fetchMock.mock.calls[0]![0])).searchParams.get('categories')!.split(',');
    expect(keys).toEqual(expect.arrayContaining(['heritage', 'building.historic', 'tourism.sights.ruines', 'entertainment.museum']));
    expect(keys).not.toContain('tourism.sights');
  });

  it('category=nature asks Geoapify for natural places, national parks and beaches', async () => {
    fetchMock.mockResolvedValueOnce(
      json({
        type: 'FeatureCollection',
        features: [
          feature('Uludağ', ['natural', 'natural.mountain'], 900),
          feature('Kültürpark', ['leisure.park', 'tourism.attraction'], 400),
        ],
      }),
    );
    const res = await request(app).get('/api/v1/destinations/izmir/places?category=nature');
    expect(res.status).toBe(200);
    expect(res.body.data.map((p: { name: string; category: string }) => [p.name, p.category])).toEqual([['Uludağ', 'nature']]);
    const keys = new URL(String(fetchMock.mock.calls[0]![0])).searchParams.get('categories')!.split(',');
    expect(keys).toEqual(['natural', 'national_park', 'beach']);
  });

  it.each([['category=hotel'], ['category='], ['limit=0'], ['limit=51'], ['radius=100'], ['radius=abc']])('rejects %s', async (qs) => {
    const res = await request(app).get(`/api/v1/destinations/izmir/places?${qs}`);
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('answers 503 SERVICE_NOT_CONFIGURED without a key', async () => {
    env.GEOAPIFY_API_KEY = undefined;
    const res = await request(app).get('/api/v1/destinations/izmir/places');
    expect(res.status).toBe(503);
    expect(res.body.code).toBe('SERVICE_NOT_CONFIGURED');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ['401', () => json({ error: 'Unauthorized' }, 401)],
    ['malformed body', () => json({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: { lat: 'x' } }] })],
  ])('answers 502 UPSTREAM_ERROR on %s without leaking the key', async (_n, make) => {
    fetchMock.mockImplementation(make as unknown as () => Promise<Response>);
    const res = await request(app).get('/api/v1/destinations/izmir/places');
    expect(res.status).toBe(502);
    expect(res.body.code).toBe('UPSTREAM_ERROR');
    expect(JSON.stringify(res.body) + JSON.stringify(warn.mock.calls)).not.toContain('test-geoapify-key');
  });

  it('keeps places whose name Geoapify sends as a number, and skips a malformed feature', async () => {
    const numbered = feature('x', ['catering.restaurant'], 120, '320');
    (numbered.properties as Record<string, unknown>).name = 320;
    const broken = { type: 'Feature', properties: { place_id: 'id-bad', lat: 'x' } };
    fetchMock.mockResolvedValue(json({ type: 'FeatureCollection', features: [numbered, broken, feature('Kordon Cafe', ['catering.cafe'], 90)] }));
    const res = await request(app).get('/api/v1/destinations/izmir/places');
    expect(res.status).toBe(200);
    expect(res.body.data.map((p: { name: string }) => p.name)).toEqual(['Kordon Cafe', '320']);
  });

  it('retries a 5xx from Geoapify once', async () => {
    fetchMock.mockResolvedValueOnce(json({ error: 'busy' }, 503)).mockResolvedValueOnce(json(collection));
    const res = await request(app).get('/api/v1/destinations/izmir/places?category=cafe');
    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('gives up after the one retry', async () => {
    fetchMock.mockImplementation(async () => json({ error: 'down' }, 502));
    const res = await request(app).get('/api/v1/destinations/izmir/places?category=museum');
    expect(res.status).toBe(502);
    expect(res.body.code).toBe('UPSTREAM_ERROR');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not retry a 429', async () => {
    fetchMock.mockImplementation(async () => json({ error: 'quota' }, 429));
    const res = await request(app).get('/api/v1/destinations/izmir/places?category=restaurant');
    expect(res.status).toBe(502);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('caches identical queries', async () => {
    fetchMock.mockResolvedValue(json(collection));
    await request(app).get('/api/v1/destinations/izmir/places?category=cafe');
    await request(app).get('/api/v1/destinations/izmir/places?category=cafe');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('GET /destinations/:slug/time', () => {
  it('returns local date, time, timezone and UTC offset', async () => {
    const res = await request(app).get('/api/v1/destinations/izmir/time');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.data).toMatchObject({ id: 'izmir', timezone: 'Europe/Istanbul', utcOffset: '+03:00', utcOffsetMinutes: 180 });
    expect(res.body.data.localDateTime).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/);
  });

  it.each([
    ['Europe/Istanbul', '2026-12-12T22:30:00Z', { localDate: '2026-12-13', localTime: '01:30:00', weekday: 'Sunday', utcOffset: '+03:00', utcOffsetMinutes: 180 }],
    ['America/New_York', '2026-07-01T03:00:00Z', { localDate: '2026-06-30', localTime: '23:00:00', utcOffset: '-04:00', utcOffsetMinutes: -240 }],
    ['Asia/Kolkata', '2026-01-01T00:00:00Z', { localTime: '05:30:00', utcOffset: '+05:30', utcOffsetMinutes: 330 }],
    ['UTC', '2026-01-01T00:00:00Z', { localTime: '00:00:00', utcOffset: '+00:00', utcOffsetMinutes: 0 }],
  ])('computes %s at %s', (tz, iso, expected) => {
    expect(localTime(tz, new Date(iso))).toMatchObject({ ...expected, utcDateTime: new Date(iso).toISOString() });
  });

  it('answers 404 for unknown destinations', async () => {
    findUnique.mockResolvedValue(null);
    expect((await request(app).get('/api/v1/destinations/nowhere/time')).status).toBe(404);
  });
});

describe('GET /currencies/rates', () => {
  const rows = (base: string, quotes: Record<string, number>) =>
    [{ date: '2026-12-11', base, quote: base, rate: 1 }, ...Object.entries(quotes).map(([quote, rate]) => ({ date: '2026-12-11', base, quote, rate }))];

  it('defaults to EUR → TRY, USD', async () => {
    fetchMock.mockResolvedValue(json(rows('EUR', { TRY: 55.3, USD: 1.08 })));
    const res = await request(app).get('/api/v1/currencies/rates');
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ base: 'EUR', date: '2026-12-11', rates: { TRY: 55.3, USD: 1.08 } });
    expect(res.body.meta.attribution[0].provider).toBe('Frankfurter');
    const u = new URL(String(fetchMock.mock.calls[0]![0]));
    expect(u.origin + u.pathname).toBe('https://api.frankfurter.dev/v2/rates');
    expect(Object.fromEntries(u.searchParams)).toEqual({ base: 'EUR', quotes: 'TRY,USD' });
  });

  it('normalizes base and targets, drops the base from targets and caches', async () => {
    fetchMock.mockResolvedValue(json(rows('TRY', { EUR: 0.018, USD: 0.0195 })));
    const res = await request(app).get('/api/v1/currencies/rates?base=try&targets=usd, eur,TRY,usd');
    expect(res.body.data).toEqual({ base: 'TRY', date: '2026-12-11', rates: { EUR: 0.018, USD: 0.0195 } });
    await request(app).get('/api/v1/currencies/rates?base=TRY&targets=EUR,USD');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([['base=EURO'], ['base=1'], ['targets=US'], ['targets=,'], ['base=USD&targets=USD'], ['base=a&base=b']])('rejects %s', async (qs) => {
    const res = await request(app).get(`/api/v1/currencies/rates?${qs}`);
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('turns an unknown currency (provider 422) into 400', async () => {
    fetchMock.mockResolvedValue(json({ status: 422, message: 'invalid currency: XXX' }, 422));
    const res = await request(app).get('/api/v1/currencies/rates?targets=XXX');
    expect(res.status).toBe(400);
    expect(res.body.details).toEqual([{ field: 'currency', message: 'Unsupported currency' }]);
  });

  it.each([
    ['503', () => json({}, 503)],
    ['wrong base', () => json(rows('USD', { TRY: 40 }))],
    ['negative rate', () => json([{ date: '2026-12-11', base: 'EUR', quote: 'TRY', rate: -1 }])],
  ])('answers 502 UPSTREAM_ERROR on %s', async (_n, make) => {
    fetchMock.mockImplementation(make as unknown as () => Promise<Response>);
    const res = await request(app).get('/api/v1/currencies/rates');
    expect(res.status).toBe(502);
    expect(res.body.code).toBe('UPSTREAM_ERROR');
  });
});

describe('GET /destinations/random', () => {
  const row = { slug: 'izmir', name: 'Izmir', country_name: 'Türkiye', country_code: 'TR', continent: 'ASIA', latitude: 38.41, longitude: 27.13, description: null };

  it('returns one random destination as a Destination DTO (not the /:slug route)', async () => {
    queryRaw.mockResolvedValue([row]);
    const res = await request(app).get('/api/v1/destinations/random?continent=asia&country=tr');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.data).toEqual({
      id: 'izmir', name: 'Izmir', country: 'Türkiye', countryCode: 'TR', continent: 'Asia',
      latitude: 38.41, longitude: 27.13, description: 'Izmir is a city in Türkiye.',
    });
    expect(findUnique).not.toHaveBeenCalled();
    const sql = sqlOf(0);
    expect(sql.sql).toMatch(/ORDER BY random\(\) LIMIT 1/);
    expect(sql.values).toEqual(['TR', 'ASIA']);
  });

  it('answers 404 when nothing matches and 400 for invalid filters', async () => {
    queryRaw.mockResolvedValue([]);
    expect((await request(app).get('/api/v1/destinations/random?country=ZZ')).body.code).toBe('DESTINATION_NOT_FOUND');
    expect((await request(app).get('/api/v1/destinations/random?continent=mars')).status).toBe(400);
  });

  it('never generates "random" as a city slug', () => {
    expect(generateCitySlug({ name: 'Random', countryCode: 'US' }, () => false)).toBe('random-us');
  });
});

describe('country aliases in search', () => {
  it.each([
    ['turkey', ['TR']], ['usa', ['US']], ['uk', ['GB']], ['united states of america', ['US']],
    ['turke', ['TR']], ['eng', []], ['paris', []],
  ])('%s → %j', (q, codes) => {
    expect(countryCodesForAlias(q)).toEqual(codes);
  });

  it('adds the alias country to the destination search SQL', async () => {
    queryRaw.mockResolvedValueOnce([]).mockResolvedValueOnce([{ total: 0 }]);
    await request(app).get('/api/v1/destinations?q=Turkey');
    const sql = sqlOf(0);
    expect(sql.sql).toContain('c.country_code IN (?)');
    expect(sql.values).toContain('TR');
  });

  it('adds the alias country to the countries search SQL', async () => {
    queryRaw.mockResolvedValueOnce([]);
    await request(app).get('/api/v1/countries?q=UK');
    const sql = sqlOf(0);
    expect(sql.sql).toContain('co.code IN (?)');
    expect(sql.values).toContain('GB');
  });
});
