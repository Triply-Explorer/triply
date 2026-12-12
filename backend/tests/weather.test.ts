import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { app } from '../src/app.js';
import { buildForecastUrl, fetchForecast } from '../src/integrations/openMeteo/openMeteo.client.js';
import { describeWeatherCode } from '../src/integrations/openMeteo/weatherCodes.js';
import { clearWeatherCache } from '../src/services/weather.service.js';
import { TtlCache } from '../src/utils/ttlCache.js';

// Hoisted above the imports: the app never reaches a real database.
const findUnique = vi.hoisted(() => vi.fn());
vi.mock('../src/config/database.js', () => ({
  prisma: { $queryRaw: vi.fn(), city: { findUnique } },
  disconnectDatabase: vi.fn(),
}));


const IZMIR = { latitude: 38.41273, longitude: 27.13838, timezone: 'Europe/Istanbul' };
const DAYS = ['2026-12-12', '2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18'];

/** Shape of a real Open-Meteo /v1/forecast response (trimmed to the requested variables). */
function fixture(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    latitude: 38.4,
    longitude: 27.125,
    generationtime_ms: 0.1,
    utc_offset_seconds: 10800,
    timezone: 'Europe/Istanbul',
    timezone_abbreviation: 'GMT+3',
    elevation: 25,
    current_units: {
      time: 'iso8601', interval: 'seconds', temperature_2m: '°C', apparent_temperature: '°C',
      relative_humidity_2m: '%', wind_speed_10m: 'km/h', weather_code: 'wmo code', is_day: '',
    },
    current: {
      time: '2026-12-12T21:45', interval: 900, temperature_2m: 11.4, apparent_temperature: 9.8,
      relative_humidity_2m: 72, wind_speed_10m: 8.6, weather_code: 2, is_day: 0,
    },
    daily_units: {
      time: 'iso8601', weather_code: 'wmo code', temperature_2m_max: '°C', temperature_2m_min: '°C',
      precipitation_probability_max: '%',
    },
    daily: {
      time: DAYS,
      weather_code: [2, 61, 3, 0, 95, 71, 45],
      temperature_2m_max: [15.1, 13.2, 14, 16.4, 12.9, 8.1, 10.5],
      temperature_2m_min: [8.4, 9, 7.2, 6.8, 7.5, 1.2, 4.3],
      precipitation_probability_max: [5, 80, 20, 0, 65, 40, null],
    },
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const fetchMock = vi.fn<typeof fetch>();

describe('GET /api/v1/destinations/:slug/weather', () => {
  let warn: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    clearWeatherCache();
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

  it('returns current weather, a 7-day forecast, units and attribution', async () => {
    fetchMock.mockResolvedValue(jsonResponse(fixture()));

    const res = await request(app).get('/api/v1/destinations/izmir/weather');

    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('public, max-age=300');
    expect(res.body.data).toEqual({
      timezone: 'Europe/Istanbul',
      units: { temperature: '°C', windSpeed: 'km/h', humidity: '%', precipitationProbability: '%' },
      current: {
        time: '2026-12-12T21:45', temperature: 11.4, apparentTemperature: 9.8, humidity: 72, windSpeed: 8.6,
        weatherCode: 2, condition: 'partly_cloudy', description: 'Partly cloudy', isDay: false,
      },
      daily: expect.any(Array),
    });
    expect(res.body.data.daily).toHaveLength(7);
    expect(res.body.data.daily[1]).toEqual({
      date: '2026-12-13', weatherCode: 61, condition: 'rain', description: 'Slight rain',
      temperatureMin: 9, temperatureMax: 13.2, precipitationProbability: 80,
    });
    expect(res.body.data.daily[6].precipitationProbability).toBeNull();
    expect(res.body.meta).toEqual({
      fetchedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T.*Z$/),
      attribution: [{ provider: 'Open-Meteo', text: 'Weather data by Open-Meteo.com', url: 'https://open-meteo.com/', license: 'CC BY 4.0', licenseUrl: 'https://creativecommons.org/licenses/by/4.0/' }],
    });
  });

  it('requests the city coordinates and timezone in Celsius and km/h with a timeout', async () => {
    fetchMock.mockResolvedValue(jsonResponse(fixture()));

    await request(app).get('/api/v1/destinations/izmir/weather');

    const [url, init] = fetchMock.mock.calls[0]!;
    const params = new URL(String(url)).searchParams;
    expect(new URL(String(url)).origin + new URL(String(url)).pathname).toBe('https://api.open-meteo.com/v1/forecast');
    expect(Object.fromEntries(params)).toMatchObject({
      latitude: '38.4127', longitude: '27.1384', timezone: 'Europe/Istanbul', forecast_days: '7',
      temperature_unit: 'celsius', wind_speed_unit: 'kmh',
    });
    expect(params.get('current')).toContain('apparent_temperature');
    expect(params.get('daily')).toContain('precipitation_probability_max');
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    expect(findUnique.mock.calls[0]![0]).toEqual({ where: { slug: 'izmir' }, select: { latitude: true, longitude: true, timezone: true } });
  });

  it('serves repeated and concurrent requests from one provider call', async () => {
    fetchMock.mockResolvedValue(jsonResponse(fixture()));

    const responses = await Promise.all([1, 2, 3].map(() => request(app).get('/api/v1/destinations/izmir/weather')));
    const again = await request(app).get('/api/v1/destinations/izmir/weather');

    expect([...responses, again].map((r) => r.status)).toEqual([200, 200, 200, 200]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(again.body.meta.fetchedAt).toBe(responses[0]!.body.meta.fetchedAt);
  });

  it('returns 404 DESTINATION_NOT_FOUND without calling the provider', async () => {
    findUnique.mockResolvedValue(null);

    const unknown = await request(app).get('/api/v1/destinations/atlantis/weather');
    const invalid = await request(app).get('/api/v1/destinations/Izmir/weather');

    for (const res of [unknown, invalid]) {
      expect(res.status).toBe(404);
      expect(res.body.code).toBe('DESTINATION_NOT_FOUND');
    }
    expect(findUnique).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ['HTTP 500', () => jsonResponse({ error: true, reason: 'boom' }, 500), 'UNAVAILABLE (HTTP 500)'],
    ['HTTP 429', () => jsonResponse({ error: true }, 429), 'RATE_LIMITED (HTTP 429)'],
    ['network failure', () => Promise.reject(new TypeError('fetch failed')), 'UNAVAILABLE'],
    ['timeout', () => Promise.reject(new DOMException('The operation timed out.', 'TimeoutError')), 'TIMEOUT'],
    ['non-JSON body', () => new Response('<html>', { status: 200 }), 'BAD_RESPONSE'],
    ['missing fields', () => jsonResponse(fixture({ current: { time: '2026-12-12T21:45' } })), 'BAD_RESPONSE'],
    ['wrong units', () => jsonResponse(fixture({ current_units: { temperature_2m: '°F', apparent_temperature: '°F', wind_speed_10m: 'mp/h', relative_humidity_2m: '%' } })), 'BAD_RESPONSE'],
    ['uneven daily arrays', () => jsonResponse(fixture({ daily: { ...(fixture().daily as object), temperature_2m_min: [1] } })), 'BAD_RESPONSE'],
  ])('answers 502 UPSTREAM_ERROR on %s and does not cache the failure', async (_label, respond, logged) => {
    fetchMock.mockImplementation(async () => respond());

    const res = await request(app).get('/api/v1/destinations/izmir/weather');

    expect(res.status).toBe(502);
    expect(res.body).toEqual({ success: false, message: 'External service unavailable', code: 'UPSTREAM_ERROR' });
    expect(res.headers['cache-control']).toBeUndefined();
    expect(String(warn.mock.calls[0]?.[0])).toBe(`open-meteo request failed: ${logged}`);

    fetchMock.mockResolvedValue(jsonResponse(fixture()));
    expect((await request(app).get('/api/v1/destinations/izmir/weather')).status).toBe(200);
  });
});

describe('Open-Meteo client', () => {
  it('aborts a slow request after the timeout', async () => {
    const slowFetch = vi.fn<typeof fetch>(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal!.reason));
        }),
    );

    await expect(fetchForecast(IZMIR, { fetch: slowFetch, timeoutMs: 20 })).rejects.toMatchObject({
      name: 'ExternalServiceError',
      kind: 'TIMEOUT',
    });
  });

  it('builds a URL without secrets and with rounded coordinates', () => {
    expect(buildForecastUrl(IZMIR).searchParams.get('latitude')).toBe('38.4127');
  });

  it('maps every documented WMO code and falls back for unknown codes', () => {
    expect(describeWeatherCode(0)).toEqual({ condition: 'clear', description: 'Clear sky' });
    expect(describeWeatherCode(99)).toEqual({ condition: 'thunderstorm', description: 'Thunderstorm with heavy hail' });
    expect(describeWeatherCode(42)).toEqual({ condition: 'unknown', description: 'Unknown' });
  });
});

describe('TtlCache', () => {
  it('expires entries after the TTL', () => {
    let now = 0;
    const cache = new TtlCache<number>(1000, 10, () => now);
    cache.set('a', 1);
    now = 999;
    expect(cache.get('a')).toBe(1);
    now = 1000;
    expect(cache.get('a')).toBeUndefined();
  });

  it('evicts the least recently used entry when full', () => {
    const cache = new TtlCache<number>(1000, 2);
    cache.set('a', 1);
    cache.set('b', 2);
    cache.get('a');
    cache.set('c', 3);
    expect(cache.size).toBe(2);
    expect(cache.get('b')).toBeUndefined();
    expect(cache.get('a')).toBe(1);
    expect(cache.get('c')).toBe(3);
  });

  it('does not cache failed loads', async () => {
    const cache = new TtlCache<number>(1000, 2);
    await expect(cache.getOrLoad('a', () => Promise.reject(new Error('x')))).rejects.toThrow('x');
    expect(await cache.getOrLoad('a', async () => 7)).toBe(7);
  });

  it('rejects invalid limits', () => {
    expect(() => new TtlCache(0, 1)).toThrow(RangeError);
    expect(() => new TtlCache(1000, 0)).toThrow(RangeError);
  });
});
