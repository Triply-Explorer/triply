import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { app } from '../src/app.js';
import { env } from '../src/config/env.js';
import { type GeoapifyPlace, isClosed, isMealPlaceTaggedAsCafe } from '../src/integrations/geoapify/geoapify.client.js';
import { chooseArea, clearPlacesCache, dedupePlaces, settleAreaSearches } from '../src/services/places.service.js';

const findUnique = vi.hoisted(() => vi.fn());
vi.mock('../src/config/database.js', () => ({
  prisma: { $queryRaw: vi.fn(), city: { findUnique } },
}));


const fetchMock = vi.fn<typeof fetch>();
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const AYDIN = { name: 'Aydın', localName: null, latitude: 37.84501, longitude: 27.83963 };

function feature(name: string, categories: string[], options: { lat?: number; lon?: number; distance?: number; raw?: Record<string, unknown>; id?: string } = {}) {
  return {
    type: 'Feature',
    properties: {
      place_id: `id-${options.id ?? name}`,
      name,
      categories,
      lat: options.lat ?? 37.85,
      lon: options.lon ?? 27.84,
      ...(options.distance === undefined ? {} : { distance: options.distance }),
      datasource: { raw: options.raw ?? {} },
    },
  };
}
const collection = (...features: unknown[]) => ({ type: 'FeatureCollection', features });
const boundary = (name: string, level: number, id: string) => ({ properties: { place_id: id, name, datasource: { raw: { admin_level: level } } } });

/** Answers Geoapify by URL: places in the circle, the boundaries, places in the area. */
function geoapify(responses: { nearby: unknown; boundaries?: unknown; area?: unknown }) {
  fetchMock.mockImplementation(async (input) => {
    const url = new URL(String(input));
    if (url.pathname === '/v1/boundaries/part-of') return json(responses.boundaries ?? collection());
    if (url.searchParams.get('filter')?.startsWith('place:')) {
      return responses.area === undefined ? json({ error: 'down' }, 500) : json(responses.area);
    }
    return json(responses.nearby);
  });
}

const place = (name: string, distance: number, extra: Partial<GeoapifyPlace> = {}): GeoapifyPlace => ({
  id: `id-${name}-${distance}`,
  name,
  localName: null,
  category: 'historic',
  address: null,
  latitude: 37.85,
  longitude: 27.84,
  distance,
  wikidata: null,
  wikipedia: null,
  ...extra,
});

beforeEach(() => {
  clearPlacesCache();
  findUnique.mockReset().mockResolvedValue(AYDIN);
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  env.GEOAPIFY_API_KEY = 'test-geoapify-key';
});
afterEach(async () => {
  await settleAreaSearches();
  vi.unstubAllGlobals();
  env.GEOAPIFY_API_KEY = undefined;
});

describe('dedupePlaces', () => {
  it('keeps one entry per Wikidata item or Wikipedia article, preferring the feature named like the article', () => {
    const result = dedupePlaces([
      place('Theatron', 28_000, { wikipedia: 'en:Magnesia ad Maeandrum' }),
      place('Magnesia ad Maeandrum', 27_500, { wikipedia: 'en:Magnesia ad Maeandrum', latitude: 37.85, longitude: 27.53 }),
      place('Stadion', 28_100, { wikipedia: 'en:Magnesia ad Maeandrum' }),
      place('Nysa', 28_000, { wikidata: 'Q1779332', latitude: 37.9 }),
      place('Nysa Antik Kenti', 28_200, { wikidata: 'Q1779332', latitude: 37.9 }),
    ]);
    expect(result.map((item) => item.name)).toEqual(['Magnesia ad Maeandrum', 'Nysa']);
  });

  it('merges the same name mapped twice close by, but not two far apart', () => {
    const result = dedupePlaces([
      place('Metanet Lokantası', 443, { latitude: 37.0661, longitude: 37.3833 }),
      place('Metanet Lokantası', 552, { latitude: 37.0668, longitude: 37.3841 }),
      place('Can Döner', 300, { latitude: 37.06, longitude: 37.38 }),
      place('Can Döner', 9_000, { latitude: 37.14, longitude: 37.38 }),
    ]);
    expect(result.map((item) => `${item.name}@${item.distance}`)).toEqual(['Can Döner@300', 'Metanet Lokantası@443', 'Can Döner@9000']);
  });
});

describe('OSM filters', () => {
  it('recognizes closed places', () => {
    expect(isClosed({ 'disused:amenity': 'restaurant' })).toBe(true);
    expect(isClosed({ 'was:amenity': 'cafe' })).toBe(true);
    expect(isClosed({ opening_hours: 'closed' })).toBe(true);
    expect(isClosed({ end_date: '2020-05' }, new Date('2026-12-19'))).toBe(true);
    expect(isClosed({ end_date: '2030' }, new Date('2026-12-19'))).toBe(false);
    expect(isClosed({ opening_hours: 'Mo-Su 08:00-23:00', amenity: 'cafe' })).toBe(false);
  });

  it('tells a café from a meal place tagged as one', () => {
    expect(isMealPlaceTaggedAsCafe({ cuisine: 'kebab' })).toBe(true);
    expect(isMealPlaceTaggedAsCafe({ cuisine: 'burger;pizza' })).toBe(true);
    expect(isMealPlaceTaggedAsCafe({ cuisine: 'coffee_shop' })).toBe(false);
    expect(isMealPlaceTaggedAsCafe({ cuisine: 'sandwich;coffee_shop' })).toBe(false);
    expect(isMealPlaceTaggedAsCafe({})).toBe(false);
  });

  it('drops closed places and meal places from the café list', async () => {
    geoapify({
      nearby: collection(
        feature('Kordon Cafe', ['catering.cafe'], { distance: 100, raw: { cuisine: 'coffee_shop' } }),
        feature('Maydanoz Dürüm', ['catering.cafe'], { distance: 200, raw: { cuisine: 'kebab' } }),
        feature('Old Cafe', ['catering.cafe'], { distance: 300, raw: { 'disused:amenity': 'cafe' } }),
      ),
    });
    const res = await request(app).get('/api/v1/destinations/aydin/places?category=cafe');
    expect(res.body.data.map((item: { name: string }) => item.name)).toEqual(['Kordon Cafe']);
  });
});

describe('chooseArea', () => {
  const found = [
    { placeId: 'mahalle', adminLevel: 8, names: ['Cumhuriyet Mahallesi'] },
    { placeId: 'efeler', adminLevel: 6, names: ['Efeler'] },
    { placeId: 'aydin', adminLevel: 4, names: ['Aydın'] },
    { placeId: 'ege', adminLevel: 3, names: ['Ege Bölgesi', 'Aegean Region'] },
    { placeId: 'tr', adminLevel: 2, names: ['Türkiye', 'Turkey'] },
  ];

  it('picks the smallest boundary named like the city, ignoring diacritics and case', () => {
    expect(chooseArea(found, ['Aydin'])?.placeId).toBe('aydin');
    expect(chooseArea([{ placeId: 'nazilli', adminLevel: 6, names: ['Nazilli'] }, ...found.slice(2)], ['Nazilli'])?.placeId).toBe('nazilli');
    expect(
      chooseArea(
        [
          { placeId: 'paris-8', adminLevel: 8, names: ['Paris'] },
          { placeId: 'paris-6', adminLevel: 6, names: ['Paris'] },
        ],
        ['Paris'],
      )?.placeId,
    ).toBe('paris-8');
  });

  it('uses the English name and the province of a centre named apart', () => {
    expect(chooseArea([{ placeId: 'tokyo-to', adminLevel: 4, names: ['東京都', 'Tokyo'] }], ['Tokyo'])?.placeId).toBe('tokyo-to');
    const hatay = [
      { placeId: 'antakya', adminLevel: 6, names: ['Antakya'] },
      { placeId: 'hatay', adminLevel: 4, names: ['Hatay'] },
    ];
    expect(chooseArea(hatay, ['Hatay'])?.placeId).toBe('hatay');
  });

  it('never picks a country or a macro-region, and gives null without a match', () => {
    expect(chooseArea(found, ['Türkiye'])).toBeNull();
    expect(chooseArea(found, ['Aegean Region'])).toBeNull();
    expect(chooseArea(found, ['Kuşadası'])).toBeNull();
  });
});

describe('GET /destinations/:slug/places?expand=area', () => {
  const nearby = collection(
    feature('Şehitler Abidesi', ['tourism.sights.memorial'], { distance: 404 }),
    feature('Tralleis', ['tourism.sights.archaeological_site'], { distance: 1611, raw: { wikidata: 'Q462630', wikipedia: 'tr:Tralleis' } }),
  );
  const area = collection(
    feature('Aphrodisias', ['tourism.sights.archaeological_site'], { lat: 37.7085, lon: 28.7236, raw: { wikidata: 'Q217368', wikipedia: 'en:Aphrodisias' } }),
    feature('Tralleis Antik Kenti', ['tourism.sights.archaeological_site'], { id: 'tralleis-2', raw: { wikidata: 'Q462630', wikipedia: 'tr:Tralleis' } }),
    feature('Didyma', ['tourism.sights.archaeological_site'], { lat: 37.385, lon: 27.2562, raw: { wikidata: 'Q2263', wikipedia: 'en:Didyma' } }),
    feature('Unnamed fountain', ['tourism.sights.memorial'], { lat: 37.6, lon: 28.0 }),
  );
  const boundaries = collection(boundary('Efeler', 6, 'efeler'), boundary('Aydın', 4, 'aydin-province'));

  it('answers the nearby list at once as pending, never cached, and merges the area once found', async () => {
    geoapify({ nearby, boundaries, area });

    const first = await request(app).get('/api/v1/destinations/aydin/places?category=historic&limit=12&expand=area');
    expect(first.status).toBe(200);
    expect(first.headers['cache-control']).toBe('no-store');
    expect(first.body.meta).toMatchObject({ area: 'pending', areaName: null, count: 2 });
    // Places with an article first, then by distance.
    expect(first.body.data.map((item: { name: string }) => item.name)).toEqual(['Tralleis', 'Şehitler Abidesi']);

    await settleAreaSearches();
    const areaCall = fetchMock.mock.calls.map(([input]) => new URL(String(input))).find((url) => url.searchParams.get('filter') === 'place:aydin-province');
    expect(areaCall).toBeDefined();
    expect(areaCall!.searchParams.get('bias')).toBeNull();
    expect(areaCall!.searchParams.get('limit')).toBe('100');

    const second = await request(app).get('/api/v1/destinations/aydin/places?category=historic&limit=12&expand=area');
    expect(second.headers['cache-control']).toBe('public, max-age=300');
    expect(second.body.meta).toMatchObject({ area: 'complete', areaName: 'Aydın' });
    const names = second.body.data.map((item: { name: string }) => item.name);
    expect(names).toEqual(['Tralleis', 'Didyma', 'Aphrodisias', 'Şehitler Abidesi', 'Unnamed fountain']);
    // Distances of area places are computed from the city centre (no bias, no Geoapify distance).
    const aphrodisias = second.body.data.find((item: { name: string }) => item.name === 'Aphrodisias');
    expect(aphrodisias.distance).toBeGreaterThan(70_000);
    expect(aphrodisias.distance).toBeLessThan(85_000);
    // One nearby search, one boundary lookup, one area search: the second answer came from caches.
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('starts one area search for concurrent requests', async () => {
    geoapify({ nearby, boundaries, area });
    await Promise.all([1, 2, 3].map(() => request(app).get('/api/v1/destinations/aydin/places?category=historic&limit=12&expand=area')));
    await settleAreaSearches();
    const areaCalls = fetchMock.mock.calls.filter(([input]) => new URL(String(input)).searchParams.get('filter')?.startsWith('place:'));
    expect(areaCalls).toHaveLength(1);
  });

  it('serves the nearby list as unavailable when the area search fails', async () => {
    geoapify({ nearby, boundaries });
    await request(app).get('/api/v1/destinations/aydin/places?category=historic&expand=area');
    await settleAreaSearches();
    const res = await request(app).get('/api/v1/destinations/aydin/places?category=historic&expand=area');
    expect(res.body.meta).toMatchObject({ area: 'unavailable', areaName: null });
    expect(res.headers['cache-control']).toBe('public, max-age=300');
    expect(res.body.data.map((item: { name: string }) => item.name)).toEqual(['Tralleis', 'Şehitler Abidesi']);
  });

  it('is unavailable without a boundary named like the city', async () => {
    geoapify({ nearby, boundaries: collection(boundary('Efeler', 6, 'efeler')), area });
    await request(app).get('/api/v1/destinations/aydin/places?category=historic&expand=area');
    await settleAreaSearches();
    const res = await request(app).get('/api/v1/destinations/aydin/places?category=historic&expand=area');
    expect(res.body.meta.area).toBe('unavailable');
    expect(fetchMock.mock.calls.some(([input]) => new URL(String(input)).searchParams.get('filter')?.startsWith('place:'))).toBe(false);
  });

  it('skips the area search when the nearby list already has enough notable places', async () => {
    const notable = collection(
      feature('Musée d’Orsay', ['entertainment.museum'], { distance: 900, raw: { wikidata: 'Q23402' } }),
      feature('Louvre', ['entertainment.museum'], { distance: 600, raw: { wikidata: 'Q19675', wikipedia: 'en:Louvre' } }),
    );
    geoapify({ nearby: notable, boundaries, area });
    const res = await request(app).get('/api/v1/destinations/aydin/places?category=museum&limit=2&expand=area');
    expect(res.body.meta).toMatchObject({ area: 'complete', areaName: null });
    expect(res.body.data.map((item: { name: string }) => item.name)).toEqual(['Louvre', 'Musée d’Orsay']);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('never widens restaurants and cafés', async () => {
    geoapify({ nearby: collection(feature('Güldeste', ['catering.restaurant'], { distance: 349 })), boundaries, area });
    const res = await request(app).get('/api/v1/destinations/aydin/places?category=restaurant&expand=area');
    expect(res.body.meta.area).toBe('unavailable');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('leaves the answer without expand as it was: nearest first, no area fields', async () => {
    geoapify({ nearby, boundaries, area });
    const res = await request(app).get('/api/v1/destinations/aydin/places?category=historic');
    expect(res.body.data.map((item: { name: string }) => item.name)).toEqual(['Şehitler Abidesi', 'Tralleis']);
    expect(res.body.meta).not.toHaveProperty('area');
    expect(res.body.data[0]).not.toHaveProperty('wikidata');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('falls back on the area search when the nearby search fails, and only for sights', async () => {
    geoapify({ nearby, boundaries, area });
    fetchMock.mockImplementation(async (input) => {
      const url = new URL(String(input));
      if (url.pathname === '/v1/boundaries/part-of') return json(boundaries);
      if (url.searchParams.get('filter')?.startsWith('place:')) return json(area);
      return json({ error: 'slow' }, 503);
    });
    const first = await request(app).get('/api/v1/destinations/aydin/places?category=historic&limit=12&expand=area');
    expect(first.status).toBe(200);
    expect(first.body.meta).toMatchObject({ area: 'pending', count: 0 });
    expect(first.headers['cache-control']).toBe('no-store');
    await settleAreaSearches();
    const second = await request(app).get('/api/v1/destinations/aydin/places?category=historic&limit=12&expand=area');
    expect(second.body.meta).toMatchObject({ area: 'complete', areaName: 'Aydın' });
    expect(second.body.data.map((item: { name: string }) => item.name)).toContain('Aphrodisias');

    const restaurants = await request(app).get('/api/v1/destinations/aydin/places?category=restaurant&expand=area');
    expect(restaurants.status).toBe(502);
    const plain = await request(app).get('/api/v1/destinations/aydin/places?category=historic');
    expect(plain.status).toBe(502);
  });

  it('lists unreferenced memorials after other sights, and keeps referenced ones in place', async () => {
    geoapify({
      nearby: collection(
        feature('Bust of a poet', ['tourism.sights.memorial'], { distance: 100, raw: { historic: 'memorial', memorial: 'bust' } }),
        feature('Old bridge marker', ['tourism.sights.memorial'], { distance: 150, raw: { historic: 'memorial' } }),
        feature('Clock Tower', ['tourism.sights.tower'], { distance: 700, raw: { historic: 'monument', wikidata: 'Q1' } }),
        feature('Old Bath', ['heritage'], { distance: 900, raw: { historic: 'building' } }),
      ),
      boundaries,
    });
    const res = await request(app).get('/api/v1/destinations/aydin/places?category=historic&limit=12&expand=area');
    expect(res.body.data.map((item: { name: string }) => item.name)).toEqual(['Clock Tower', 'Old Bath', 'Bust of a poet', 'Old bridge marker']);
    expect(res.body.data[0]).not.toHaveProperty('memorial');
  });

  it('lists a name once: other branches of a chain give way to the next place', async () => {
    geoapify({
      nearby: collection(
        feature('Starbucks', ['catering.cafe'], { id: 'sb-1', distance: 100 }),
        feature("Tully's Coffee", ['catering.cafe'], { id: 'tc-1', distance: 200 }),
        feature('Starbucks', ['catering.cafe'], { id: 'sb-2', distance: 900 }),
        feature('Tullys Coffee', ['catering.cafe'], { id: 'tc-2', distance: 1000 }),
        feature('Can Pide 3', ['catering.cafe'], { id: 'cp-3', distance: 1100 }),
        feature('can pide4', ['catering.cafe'], { id: 'cp-4', distance: 1200 }),
        feature('Café 1939', ['catering.cafe'], { id: 'c-1939', distance: 1300 }),
        feature('Café', ['catering.cafe'], { id: 'c', distance: 1400 }),
      ),
    });
    const res = await request(app).get('/api/v1/destinations/aydin/places?category=cafe&limit=12');
    expect(res.body.data.map((item: { name: string }) => item.name)).toEqual(['Starbucks', "Tully's Coffee", 'Can Pide 3', 'Café 1939', 'Café']);
  });

  it('rejects an unknown expand value', async () => {
    const res = await request(app).get('/api/v1/destinations/aydin/places?expand=world');
    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
