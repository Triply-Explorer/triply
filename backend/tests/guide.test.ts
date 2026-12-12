import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { app } from '../src/app.js';
import { candidateTitles, findCityIntroduction, trimIntroduction } from '../src/integrations/wikipedia/wikipedia.client.js';
import { clearGuideCache } from '../src/services/guide.service.js';
import { createConcurrencyLimit } from '../src/utils/concurrencyLimit.js';

// Hoisted above the imports: the app never reaches a real database.
const findUnique = vi.hoisted(() => vi.fn());
vi.mock('../src/config/database.js', () => ({
  prisma: { $queryRaw: vi.fn(), city: { findUnique } },
  disconnectDatabase: vi.fn(),
}));

const IZMIR = {
  slug: 'izmir', name: 'Izmir', localName: null, adminRegion: 'Izmir', countryCode: 'TR',
  latitude: 38.41273, longitude: 27.13838, description: 'A relaxed port city on the Aegean coast.',
  wikidataId: null, country: { name: 'Türkiye' },
};
const NEW_YORK = {
  ...IZMIR, slug: 'new-york', name: 'New York', adminRegion: 'New York', countryCode: 'US',
  latitude: 40.71427, longitude: -74.00597, description: null, country: { name: 'United States' },
};

const IZMIR_EXTRACT =
  'İzmir ( ; Turkish: [ˈizmiɾ]), also known as Smyrna, is the third most populous city in Turkey.\n' +
  'It is on the Aegean coast of Anatolia and is the capital of İzmir Province. '.repeat(6);

/** Shape of a real Action API query response (formatversion=2), trimmed. */
function izmirResponse(page: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    batchcomplete: true,
    query: {
      redirects: [{ from: 'Izmir', to: 'İzmir' }],
      pages: [
        {
          pageid: 580279, ns: 0, title: 'İzmir', extract: IZMIR_EXTRACT,
          coordinates: [{ lat: 38.42444444, lon: 27.13222222, primary: true, globe: 'earth' }],
          pageprops: { wikibase_item: 'Q35997' },
          fullurl: 'https://en.wikipedia.org/wiki/%C4%B0zmir',
          ...page,
        },
        { ns: 0, title: 'Izmir (city)', missing: true },
      ],
    },
    limits: { extracts: 20, coordinates: 500 },
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const fetchMock = vi.fn<typeof fetch>();

describe('GET /api/v1/destinations/:slug/guide', () => {
  let warn: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    clearGuideCache();
    findUnique.mockReset();
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    findUnique.mockResolvedValue(IZMIR);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    warn.mockRestore();
  });

  it('returns the verified Wikipedia introduction with source URL, attribution and license', async () => {
    fetchMock.mockResolvedValue(jsonResponse(izmirResponse()));

    const res = await request(app).get('/api/v1/destinations/izmir/guide');

    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('public, max-age=300');
    expect(res.body.data).toEqual({
      id: 'izmir', name: 'Izmir', country: 'Türkiye', countryCode: 'TR',
      overview: {
        text: expect.stringMatching(/^İzmir \(Turkish: \[ˈizmiɾ\]\), also known as Smyrna/),
        source: 'wikipedia',
        sourceUrl: 'https://en.wikipedia.org/wiki/%C4%B0zmir',
        title: 'İzmir',
        wikidataId: 'Q35997',
        language: 'en',
      },
    });
    expect(res.body.data.overview.text.length).toBeLessThanOrEqual(1200);
    expect(res.body.meta).toEqual({
      wikipedia: 'ok',
      attribution: [{
        provider: 'Wikipedia',
        text: 'Excerpt from the Wikipedia article "İzmir", available under CC BY-SA 4.0',
        url: 'https://en.wikipedia.org/wiki/%C4%B0zmir',
        license: 'CC BY-SA 4.0',
        licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
      }],
    });
  });

  it('queries the Action API once with all candidate titles, a User-Agent and a timeout', async () => {
    fetchMock.mockResolvedValue(jsonResponse(izmirResponse()));

    await request(app).get('/api/v1/destinations/izmir/guide');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    const u = new URL(String(url));
    expect(u.origin + u.pathname).toBe('https://en.wikipedia.org/w/api.php');
    expect(Object.fromEntries(u.searchParams)).toMatchObject({
      action: 'query', format: 'json', formatversion: '2', redirects: '1',
      prop: 'extracts|coordinates|pageprops|info', exintro: '1', explaintext: '1', inprop: 'url',
      titles: 'Izmir|Izmir (city)|Izmir City|Izmir, Türkiye',
    });
    expect((init?.headers as Record<string, string>)['User-Agent']).toMatch(/^TRIPLY\/0\.1/);
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it('skips a disambiguation page and picks the verified city article', async () => {
    findUnique.mockResolvedValue(NEW_YORK);
    fetchMock.mockResolvedValue(jsonResponse({
      query: {
        redirects: [{ from: 'New York (city)', to: 'New York City' }, { from: 'New York City', to: 'New York City' }],
        pages: [
          { ns: 0, title: 'New York', extract: 'New York most commonly refers to:', pageprops: { disambiguation: '', wikibase_item: 'Q22654' }, fullurl: 'https://en.wikipedia.org/wiki/New_York' },
          { ns: 0, title: 'New York City', extract: 'New York is the most populous city in the United States.', coordinates: [{ lat: 40.7127, lon: -74.0061, primary: true, globe: 'earth' }], pageprops: { wikibase_item: 'Q60' }, fullurl: 'https://en.wikipedia.org/wiki/New_York_City' },
        ],
      },
    }));

    const res = await request(app).get('/api/v1/destinations/new-york/guide');

    expect(res.body.data.overview).toMatchObject({ source: 'wikipedia', title: 'New York City', wikidataId: 'Q60' });
  });

  it.each([
    ['a same-named place far away', { coordinates: [{ lat: 33.66, lon: -95.55, primary: true, globe: 'earth' }] }],
    ['an article without coordinates', { coordinates: undefined }],
    ['a disambiguation page', { pageprops: { disambiguation: '' } }],
    ['an empty extract', { extract: '' }],
  ])('rejects %s and falls back to the curated description', async (_label, override) => {
    fetchMock.mockResolvedValue(jsonResponse(izmirResponse(override)));

    const res = await request(app).get('/api/v1/destinations/izmir/guide');

    expect(res.status).toBe(200);
    expect(res.body.data.overview).toEqual({
      text: 'A relaxed port city on the Aegean coast.', source: 'curated',
      sourceUrl: null, title: null, wikidataId: null, language: 'en',
    });
    expect(res.body.meta).toEqual({ wikipedia: 'no_match', attribution: [] });
  });

  it('rejects a redirect to a section and a Wikidata mismatch', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ query: { redirects: [{ from: 'Izmir', to: 'Turkey', tofragment: 'Cities' }], pages: [] } }));
    expect((await request(app).get('/api/v1/destinations/izmir/guide')).body.meta.wikipedia).toBe('no_match');

    clearGuideCache();
    findUnique.mockResolvedValue({ ...IZMIR, wikidataId: 'Q1' });
    fetchMock.mockResolvedValue(jsonResponse(izmirResponse()));
    expect((await request(app).get('/api/v1/destinations/izmir/guide')).body.meta.wikipedia).toBe('no_match');
  });

  it('generates a sentence when there is no match and no description', async () => {
    findUnique.mockResolvedValue(NEW_YORK);
    fetchMock.mockResolvedValue(jsonResponse({ query: { pages: [{ ns: 0, title: 'New York', missing: true }] } }));

    const res = await request(app).get('/api/v1/destinations/new-york/guide');

    expect(res.body.data.overview).toMatchObject({ text: 'New York is a city in United States.', source: 'generated' });
  });

  it.each([
    ['HTTP 503', () => jsonResponse({}, 503), 'UNAVAILABLE (HTTP 503)'],
    ['HTTP 429', () => jsonResponse({}, 429), 'RATE_LIMITED (HTTP 429)'],
    ['timeout', () => Promise.reject(new DOMException('timed out', 'TimeoutError')), 'TIMEOUT'],
    ['network failure', () => Promise.reject(new TypeError('fetch failed')), 'UNAVAILABLE'],
    ['non-JSON body', () => new Response('<html>'), 'BAD_RESPONSE'],
    ['unexpected shape', () => jsonResponse({ query: { pages: 'nope' } }), 'BAD_RESPONSE'],
    ['non-Wikipedia URL', () => jsonResponse(izmirResponse({ fullurl: 'https://evil.example/wiki/x' })), 'BAD_RESPONSE'],
  ])('falls back gracefully on %s without caching the failure', async (_label, respond, logged) => {
    fetchMock.mockImplementation(async () => respond());

    const res = await request(app).get('/api/v1/destinations/izmir/guide');

    expect(res.status).toBe(200);
    expect(res.body.data.overview.source).toBe('curated');
    expect(res.body.meta).toEqual({ wikipedia: 'unavailable', attribution: [] });
    expect(String(warn.mock.calls[0]?.[0])).toBe(`wikipedia request failed: ${logged}`);

    fetchMock.mockResolvedValue(jsonResponse(izmirResponse()));
    expect((await request(app).get('/api/v1/destinations/izmir/guide')).body.meta.wikipedia).toBe('ok');
  });

  it('caches matches and serves concurrent requests with one upstream call', async () => {
    fetchMock.mockResolvedValue(jsonResponse(izmirResponse()));

    const results = await Promise.all([1, 2, 3].map(() => request(app).get('/api/v1/destinations/izmir/guide')));
    await request(app).get('/api/v1/destinations/izmir/guide');

    expect(results.map((r) => r.body.meta.wikipedia)).toEqual(['ok', 'ok', 'ok']);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('returns 404 DESTINATION_NOT_FOUND without calling Wikipedia', async () => {
    findUnique.mockResolvedValue(null);

    for (const slug of ['atlantis', 'Izmir']) {
      const res = await request(app).get(`/api/v1/destinations/${slug}/guide`);
      expect(res.status).toBe(404);
      expect(res.body.code).toBe('DESTINATION_NOT_FOUND');
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('Wikipedia matching helpers', () => {
  const base = { localName: null, adminRegion: null, latitude: 0, longitude: 0, wikidataId: null };

  it('tries city-specific titles first when the city shares the country name', () => {
    expect(candidateTitles({ ...base, name: 'Luxembourg', countryName: 'Luxembourg' }).slice(0, 3)).toEqual(
      ['Luxembourg (city)', 'Luxembourg City', 'Luxembourg, Luxembourg'],
    );
    expect(candidateTitles({ ...base, name: 'Paris', adminRegion: 'Texas', countryName: 'United States' })).toEqual(
      ['Paris', 'Paris (city)', 'Paris City', 'Paris, Texas', 'Paris, United States'],
    );
  });

  it('trims long introductions at a sentence end and cleans empty parentheses', () => {
    const text = trimIntroduction(`Kyoto ( ; Japanese: 京都) is a city. ${'It has many temples. '.repeat(100)}`);
    expect(text.startsWith('Kyoto (Japanese: 京都) is a city.')).toBe(true);
    expect(text.length).toBeLessThanOrEqual(1200);
    expect(text.endsWith('temples.')).toBe(true);
  });

  it('aborts a slow request after the timeout', async () => {
    const slowFetch = vi.fn<typeof fetch>((_url, init) => new Promise((_r, reject) => {
      init?.signal?.addEventListener('abort', () => reject(init.signal!.reason));
    }));
    await expect(findCityIntroduction({ ...base, name: 'X', countryName: 'Y' }, { fetch: slowFetch, timeoutMs: 20 }))
      .rejects.toMatchObject({ name: 'ExternalServiceError', kind: 'TIMEOUT' });
  });

  it('limits concurrency', async () => {
    const run = createConcurrencyLimit(3);
    let active = 0;
    let peak = 0;
    await Promise.all(Array.from({ length: 10 }, () => run(async () => {
      peak = Math.max(peak, ++active);
      await new Promise((r) => setTimeout(r, 5));
      active--;
    })));
    expect(peak).toBe(3);
  });
});
