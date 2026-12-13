import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Replace the real Prisma client: these tests never touch a database.
const queryRaw = vi.hoisted(() => vi.fn());
const findUnique = vi.hoisted(() => vi.fn());
vi.mock('../src/config/database.js', () => ({
  prisma: { $queryRaw: queryRaw, city: { findUnique } },
  disconnectDatabase: vi.fn(),
}));

const { app } = await import('../src/app.js');
const { Prisma } = await import('../src/generated/prisma/client.js');

/** Rebuilds the SQL and bind values of the n-th $queryRaw call. */
function sqlOf(call: number): { sql: string; values: unknown[] } {
  const [strings, ...values] = queryRaw.mock.calls[call] as [TemplateStringsArray, ...unknown[]];
  const query = Prisma.sql(strings, ...values);
  return { sql: query.sql.replace(/\s+/g, ' '), values: query.values };
}

const IZMIR_ROW = {
  slug: 'izmir',
  name: 'Izmir',
  country_name: 'Türkiye',
  country_code: 'TR',
  continent: 'ASIA',
  latitude: 38.41273,
  longitude: 27.13838,
  description: 'Aegean city.',
};

function mockDestinationPage(rows: unknown[], total = rows.length): void {
  queryRaw.mockImplementation(async (strings: TemplateStringsArray) =>
    strings.join('').includes('count(*)::int AS total') ? [{ total }] : rows,
  );
}

function resetMocks(): void {
  queryRaw.mockReset();
  findUnique.mockReset();
}

describe('GET /api/v1/destinations', () => {
  beforeEach(resetMocks);

  it('returns Destination DTOs with page meta and cache headers', async () => {
    mockDestinationPage([IZMIR_ROW, { ...IZMIR_ROW, slug: 'istanbul', name: 'Istanbul', continent: 'EUROPE', description: null }], 2);

    const res = await request(app).get('/api/v1/destinations');

    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('public, max-age=300');
    expect(res.body).toEqual({
      success: true,
      data: [
        {
          id: 'izmir',
          name: 'Izmir',
          country: 'Türkiye',
          countryCode: 'TR',
          continent: 'Asia',
          latitude: 38.41273,
          longitude: 27.13838,
          description: 'Aegean city.',
        },
        expect.objectContaining({ id: 'istanbul', continent: 'Europe', description: 'Istanbul is a city in Türkiye.' }),
      ],
      meta: { page: 1, limit: 20, total: 2, totalPages: 1 },
    });
    expect(Object.keys(res.body.data[0]).sort()).toEqual(
      ['continent', 'country', 'countryCode', 'description', 'id', 'latitude', 'longitude', 'name'],
    );
  });

  it('runs exactly two queries (page + count), whatever the page size', async () => {
    mockDestinationPage(Array.from({ length: 12 }, (_, i) => ({ ...IZMIR_ROW, slug: `city-${i}` })), 12);

    await request(app).get('/api/v1/destinations?limit=100');

    expect(queryRaw).toHaveBeenCalledTimes(2);
    expect(findUnique).not.toHaveBeenCalled();
  });

  it.each([
    ['İzmir', 'izmir'],
    ['IZMIR', 'izmir'],
    ['  ıZMİR  ', 'izmir'],
    ['TÜRKİYE', 'turkiye'],
    ['São   Paulo', 'sao paulo'],
  ])('normalizes q=%j to %j for city and country search', async (q, normalized) => {
    mockDestinationPage([]);

    const res = await request(app).get('/api/v1/destinations').query({ q });

    expect(res.status).toBe(200);
    const { sql, values } = sqlOf(0);
    expect(sql).toContain('strpos(c.search_name,');
    expect(sql).toContain('strpos(co.search_name,');
    expect(sql).toContain('starts_with(c.search_name,');
    expect(values).toContain(normalized);
  });

  it('combines search, country, continent, sorting and pagination', async () => {
    mockDestinationPage([], 45);

    const res = await request(app).get('/api/v1/destinations?q=an&country=tr&continent=north-america&sort=-name&page=3&limit=10');

    expect(res.status).toBe(200);
    expect(res.body.meta).toEqual({ page: 3, limit: 10, total: 45, totalPages: 5 });
    const { sql, values } = sqlOf(0);
    expect(sql).toMatch(/WHERE .*strpos.* AND c\.country_code = \? AND c\.continent = CAST\(\? AS continent\)/);
    expect(sql).toContain('ORDER BY c.search_name COLLATE "C" DESC, c.slug COLLATE "C"');
    expect(values).toEqual(['an', 'an', 'TR', 'NORTH_AMERICA', 10, 20]);
    expect(sqlOf(1).values).toEqual(['an', 'an', 'TR', 'NORTH_AMERICA']);
  });

  it('sorts by name with the slug as tie-breaker by default', async () => {
    mockDestinationPage([]);
    await request(app).get('/api/v1/destinations');
    expect(sqlOf(0).sql).toContain('ORDER BY c.search_name COLLATE "C", c.slug COLLATE "C" LIMIT');
  });

  it('ignores an empty or whitespace-only q', async () => {
    mockDestinationPage([]);
    await request(app).get('/api/v1/destinations?q=%20%20');
    expect(sqlOf(0).sql).not.toContain('strpos');
  });

  it('returns an empty page with 200', async () => {
    mockDestinationPage([], 12);

    const res = await request(app).get('/api/v1/destinations?page=99');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: [], meta: { page: 99, limit: 20, total: 12, totalPages: 1 } });
  });

  it.each([
    ['limit=500', 'limit'],
    ['limit=0', 'limit'],
    ['limit=abc', 'limit'],
    ['page=0', 'page'],
    ['page=1.5', 'page'],
    ['page=-1', 'page'],
    ['country=TUR', 'country'],
    ['country=1A', 'country'],
    ['continent=mars', 'continent'],
    ['continent=Europe', 'continent'],
    ['sort=population-desc', 'sort'],
    ['featured=yes', 'featured'],
    [`q=${'a'.repeat(101)}`, 'q'],
    ['q=a&q=b', 'q'],
  ])('rejects %s with 400 VALIDATION_ERROR', async (query, field) => {
    const res = await request(app).get(`/api/v1/destinations?${query}`);

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ success: false, message: 'Invalid query parameters', code: 'VALIDATION_ERROR' });
    expect(res.body.details).toEqual([{ field, message: expect.any(String) }]);
    expect(res.headers['cache-control']).toBeUndefined();
    expect(queryRaw).not.toHaveBeenCalled();
  });

  it('reports every invalid field and never echoes the input', async () => {
    const res = await request(app).get('/api/v1/destinations?limit=500&country=<script>&continent=<b>');

    expect(res.status).toBe(400);
    expect(res.body.details.map((d: { field: string }) => d.field).sort()).toEqual(['continent', 'country', 'limit']);
    expect(res.text).not.toContain('<script>');
  });

  it('ignores unknown query parameters', async () => {
    mockDestinationPage([]);
    const res = await request(app).get('/api/v1/destinations?foo=bar');
    expect(res.status).toBe(200);
  });

  it('answers 503 DATABASE_UNAVAILABLE without leaking details when the database fails', async () => {
    const error = Object.assign(new Error('connect to postgresql://user:Secret@db.example.com failed'), {
      name: 'PrismaClientKnownRequestError',
      code: 'P1001',
    });
    queryRaw.mockRejectedValue(error);
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

    const res = await request(app).get('/api/v1/destinations');

    expect(res.status).toBe(503);
    expect(res.body).toEqual({ success: false, message: 'Database connection unavailable', code: 'DATABASE_UNAVAILABLE' });
    const logged = consoleError.mock.calls.flat().map(String).join(' ');
    expect(logged).toContain('P1001');
    expect(logged).not.toContain('Secret');
    consoleError.mockRestore();
  });

  it('answers 503 (not 500) when the pool cannot open a connection in time', async () => {
    queryRaw.mockRejectedValue(new Error('Connection terminated due to connection timeout'));
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

    const res = await request(app).get('/api/v1/destinations');

    expect(res.status).toBe(503);
    expect(res.body.code).toBe('DATABASE_UNAVAILABLE');
    expect(consoleError.mock.calls.flat().map(String).join(' ')).toContain('PG_CONNECT_TIMEOUT');
    consoleError.mockRestore();
  });
});

describe('GET /api/v1/destinations/:slug', () => {
  beforeEach(resetMocks);

  const NEW_YORK = {
    slug: 'new-york',
    name: 'New York',
    countryCode: 'US',
    continent: 'NORTH_AMERICA',
    latitude: 40.71427,
    longitude: -74.00597,
    description: null,
    localName: null,
    adminRegion: 'New York',
    timezone: 'America/New_York',
    population: 8804190,
    isCapital: false,
    isFeatured: true,
    country: { name: 'United States' },
  };

  it('returns the DestinationDetail DTO', async () => {
    findUnique.mockResolvedValue(NEW_YORK);

    const res = await request(app).get('/api/v1/destinations/new-york');

    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('public, max-age=300');
    expect(res.body).toEqual({
      success: true,
      data: {
        id: 'new-york',
        name: 'New York',
        country: 'United States',
        countryCode: 'US',
        continent: 'North America',
        latitude: 40.71427,
        longitude: -74.00597,
        description: 'New York is a city in United States.',
        localName: null,
        adminRegion: 'New York',
        timezone: 'America/New_York',
        population: 8804190,
        isCapital: false,
        isFeatured: true,
        images: [],
        localFoods: [],
      },
    });
    expect(findUnique).toHaveBeenCalledTimes(1);
    expect(findUnique.mock.calls[0]![0].where).toEqual({ slug: 'new-york' });
  });

  it('returns 404 DESTINATION_NOT_FOUND for an unknown slug', async () => {
    findUnique.mockResolvedValue(null);

    const res = await request(app).get('/api/v1/destinations/atlantis');

    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ success: false, message: 'Destination not found', code: 'DESTINATION_NOT_FOUND' });
  });

  it.each(['Izmir', '%C4%B0zmir', 'izmir_', 'new--york', '-izmir', 'a'.repeat(101), "izmir'%20OR%201=1"])(
    'returns 404 for the invalid slug %s without querying',
    async (slug) => {
      const res = await request(app).get(`/api/v1/destinations/${slug}`);

      expect(res.status).toBe(404);
      expect(res.body.code).toBe('DESTINATION_NOT_FOUND');
      expect(findUnique).not.toHaveBeenCalled();
    },
  );
});

describe('GET /api/v1/destinations featured and population', () => {
  beforeEach(resetMocks);

  it.each([
    ['featured=true&sort=-population', 'c.is_featured = ?', true, 'ORDER BY c.population DESC NULLS LAST'],
    ['featured=false&sort=population', 'c.is_featured = ?', false, 'ORDER BY c.population ASC NULLS LAST'],
  ])('supports %s', async (query, condition, value, order) => {
    queryRaw.mockResolvedValueOnce([]).mockResolvedValueOnce([{ total: 0 }]);
    const res = await request(app).get(`/api/v1/destinations?${query}&country=tr&continent=asia&page=2&limit=5`);
    expect(res.status).toBe(200);
    expect(res.body.meta).toEqual({ page: 2, limit: 5, total: 0, totalPages: 0 });
    const { sql, values } = sqlOf(0);
    expect(sql).toContain(condition);
    expect(sql).toContain(order);
    expect(values).toEqual(['TR', 'ASIA', value, 5, 5]);
    expect(sqlOf(1).values).toEqual(['TR', 'ASIA', value]);
  });
});

describe('GET /api/v1/countries', () => {
  beforeEach(resetMocks);

  const ROWS = [
    { code: 'FR', name: 'France', destination_count: 1, continent: 'EUROPE', capital: 'Paris', currency_code: 'EUR', currency_name: 'Euro', languages: ['fr-FR', 'frp'] },
    { code: 'TR', name: 'Türkiye', destination_count: 2, continent: 'ASIA', capital: 'Ankara', currency_code: 'TRY', currency_name: 'Lira', languages: ['tr-TR', 'ku'] },
    { code: 'AQ', name: 'Antarctica', destination_count: 0, continent: null, capital: null, currency_code: null, currency_name: null, languages: [] },
  ];

  it('returns Country DTOs with a total and no pagination', async () => {
    queryRaw.mockResolvedValue(ROWS);

    const res = await request(app).get('/api/v1/countries');

    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('public, max-age=300');
    expect(res.body).toEqual({
      success: true,
      data: [
        { code: 'FR', name: 'France', continent: 'Europe', destinationCount: 1, capital: 'Paris', currency: { code: 'EUR', name: 'Euro' }, languages: ['fr-FR', 'frp'], flagEmoji: '🇫🇷' },
        { code: 'TR', name: 'Türkiye', continent: 'Asia', destinationCount: 2, capital: 'Ankara', currency: { code: 'TRY', name: 'Lira' }, languages: ['tr-TR', 'ku'], flagEmoji: '🇹🇷' },
        { code: 'AQ', name: 'Antarctica', continent: null, destinationCount: 0, capital: null, currency: null, languages: [], flagEmoji: '🇦🇶' },
      ],
      meta: { total: 3 },
    });
    expect(queryRaw).toHaveBeenCalledTimes(1);
    expect(sqlOf(0).sql).not.toContain('LIMIT');
  });

  it('filters countries with destinations and searches with Turkish normalization', async () => {
    queryRaw.mockResolvedValue([]);

    const res = await request(app).get('/api/v1/countries?hasDestinations=true&q=T%C3%9CRK%C4%B0YE&sort=-destinationCount');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: [], meta: { total: 0 } });
    const { sql, values } = sqlOf(0);
    expect(sql).toContain('d.n IS NOT NULL');
    expect(sql).toContain('ORDER BY destination_count DESC');
    expect(values).toEqual(['turkiye']);
  });

  it('filters by continent', async () => {
    queryRaw.mockResolvedValue([]);
    await request(app).get('/api/v1/countries?continent=south-america');
    const { sql, values } = sqlOf(0);
    expect(sql).toContain('co.continent = CAST(? AS continent)');
    expect(values).toEqual(['SOUTH_AMERICA']);
  });

  it('applies no destination filter for hasDestinations=false', async () => {
    queryRaw.mockResolvedValue([]);
    await request(app).get('/api/v1/countries?hasDestinations=false');
    expect(sqlOf(0).sql).not.toContain('d.n IS NOT NULL');
  });

  it.each([
    ['hasDestinations=yes', 'hasDestinations'],
    ['hasDestinations=1', 'hasDestinations'],
    ['sort=population', 'sort'],
    ['continent=Europe', 'continent'],
    [`q=${'x'.repeat(101)}`, 'q'],
  ])('rejects %s with 400 VALIDATION_ERROR', async (query, field) => {
    const res = await request(app).get(`/api/v1/countries?${query}`);

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
    expect(res.body.details).toEqual([{ field, message: expect.any(String) }]);
    expect(queryRaw).not.toHaveBeenCalled();
  });
});
