/**
 * Offline tests for local foods and the passport: the curated seed file, validation and route
 * protection. The database is mocked; the SQL runs in
 * tests/integration/foodsPassport.db.test.ts.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const findUnique = vi.hoisted(() => vi.fn());
const queryRaw = vi.hoisted(() => vi.fn());
vi.mock('../src/config/database.js', () => ({
  prisma: { user: { findUnique }, $queryRaw: queryRaw, $executeRaw: queryRaw },
  disconnectDatabase: vi.fn(),
}));

const { app } = await import('../src/app.js');
const { signAccessToken } = await import('../src/auth/tokens.js');
const { loadLocalFoodsSeed } = await import('../src/seed/localFoodsSeed.js');
const { normalizeCountryCode, stampBodySchema } = await import('../src/validators/passport.validators.js');

const USER_ID = '6f1c2a4e-8b3d-4c5e-9f00-1a2b3c4d5e6f';
const seedPath = fileURLToPath(new URL('../prisma/seed-data/local-foods.json', import.meta.url));

beforeEach(() => {
  findUnique.mockReset();
  queryRaw.mockReset();
});

describe('curated local foods file', () => {
  const foods = loadLocalFoodsSeed(seedPath);

  it('is valid and covers every featured destination country', () => {
    expect(foods.length).toBeGreaterThanOrEqual(100);
    const countries = new Set(foods.map((food) => food.countryCode));
    for (const code of ['TR', 'JP', 'EG', 'GB', 'US', 'BR', 'AU', 'ZA', 'IT', 'FR']) expect(countries).toContain(code);
  });

  it('has city specialities for Izmir and Istanbul', () => {
    const izmir = foods.filter((food) => food.city === 'izmir').map((food) => food.name);
    expect(izmir).toContain('Boyoz');
    expect(foods.some((food) => food.city === 'istanbul')).toBe(true);
  });

  it('links every dish to a source over https: a registry record, an article or (older dishes) a Wikipedia lookup', () => {
    for (const food of foods) {
      expect(food.sourceUrl).toMatch(
        /^https:\/\/(en\.wikipedia\.org\/wiki\/Special:Search\?|ci\.turkpatent\.gov\.tr\/cografi-isaretler\/\d+$|[a-z]{2}\.wikipedia\.org\/wiki\/[^:?#]+$)/,
      );
    }
  });

  describe('geographical indications', () => {
    const cities: { slug: string; countryCode: string; adminRegion: string | null }[] = JSON.parse(
      readFileSync(fileURLToPath(new URL('../prisma/seed-data/cities.json', import.meta.url)), 'utf8'),
    ).records;
    const bySlug = new Map(cities.map((city) => [city.slug, city]));
    const registry = foods.filter((food) => food.sourceUrl?.startsWith('https://ci.turkpatent.gov.tr/'));
    /** Admin regions a dish reaches: its region links' cities' regions. */
    const regionsOf = (food: (typeof foods)[number]) =>
      (food.places ?? []).filter((place) => place.coversRegion).map((place) => bySlug.get(place.city)?.adminRegion);

    it('links every place to a catalog city of the dish country, regional ones only where a region exists', () => {
      for (const food of foods) {
        for (const place of food.places ?? []) {
          const city = bySlug.get(place.city);
          expect(city, `${food.name} → ${place.city}`).toBeDefined();
          expect(city!.countryCode).toBe(food.countryCode);
          if (place.coversRegion) expect(city!.adminRegion).toBeTruthy();
        }
      }
    });

    it('reaches all 81 Turkish provinces', () => {
      const provinces = new Set(cities.filter((city) => city.countryCode === 'TR').map((city) => city.adminRegion));
      const reached = new Set(registry.flatMap(regionsOf));
      expect(provinces.size).toBe(81);
      for (const province of provinces) expect(reached, String(province)).toContain(province);
    });

    it('keeps one record per registered product and never two with the same name', () => {
      const urls = registry.map((food) => food.sourceUrl);
      expect(new Set(urls).size).toBe(urls.length);
      const names = foods.map((food) => `${food.countryCode}|${food.name.toLocaleLowerCase('tr')}`);
      expect(new Set(names).size).toBe(names.length);
    });

    it('ties a district product to its district and its province, and a regional one to the whole province', () => {
      const find = (name: string) => foods.find((food) => food.name === name);
      expect(find('Nazilli Pidesi')?.places).toEqual([
        { city: 'nazilli', coversRegion: false },
        { city: 'aydin', coversRegion: true },
      ]);
      expect(find('Aydın İnciri')?.places).toEqual([{ city: 'aydin', coversRegion: true, featuredRank: 1 }]);
      // Ege İnciri's boundary is all of Aydın plus districts of İzmir outside the city itself.
      expect(find('Ege İnciri')?.places).toEqual([{ city: 'aydin', coversRegion: true }]);
      expect(find('Antep Fıstığı')?.places).toEqual([{ city: 'gaziantep', coversRegion: true }]);
      // A traditional product name (no geographic area) belongs to the whole country.
      expect(find('Döner')).toMatchObject({ city: null });
      expect(find('Döner')?.places).toBeUndefined();
    });

    it('shows only free Wikimedia Commons images, each credited', () => {
      for (const food of foods.filter((item) => item.imageUrl)) {
        expect(food.imageUrl).toMatch(/^https:\/\/upload\.wikimedia\.org\/wikipedia\/commons\/[^?]+$/);
        expect(food.imageAttribution).toMatch(/Wikimedia Commons$/);
      }
    });
  });
});

describe('passport validation', () => {
  it('normalizes country codes and rejects anything else', () => {
    expect(normalizeCountryCode('hu')).toBe('HU');
    expect(normalizeCountryCode('HUN')).toBeNull();
    expect(normalizeCountryCode('1A')).toBeNull();
  });

  it('accepts no body, a past date and null', () => {
    expect(stampBodySchema.parse(undefined)).toEqual({});
    expect(stampBodySchema.parse({ firstVisitedOn: '2019-07-14' })).toEqual({ firstVisitedOn: '2019-07-14' });
    expect(stampBodySchema.parse({ firstVisitedOn: null })).toEqual({ firstVisitedOn: null });
  });

  it('rejects future dates, impossible dates and unknown fields', () => {
    expect(stampBodySchema.safeParse({ firstVisitedOn: '2999-01-01' }).success).toBe(false);
    expect(stampBodySchema.safeParse({ firstVisitedOn: '2019-02-30' }).success).toBe(false);
    expect(stampBodySchema.safeParse({ source: 'TRIP' }).success).toBe(false);
  });
});

describe('routes', () => {
  it.each([
    ['get', '/api/v1/users/me/passport'],
    ['put', '/api/v1/users/me/passport/HU'],
    ['delete', '/api/v1/users/me/passport/HU'],
  ] as const)('%s %s requires a Bearer token', async (method, path) => {
    const res = await request(app)[method](path);
    expect(res.status).toBe(401);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(queryRaw).not.toHaveBeenCalled();
  });

  it('answers a malformed country code with 404 COUNTRY_NOT_FOUND', async () => {
    findUnique.mockResolvedValue({ tokenVersion: 0 });
    const token = await signAccessToken({ userId: USER_ID, tokenVersion: 0 });
    const res = await request(app).put('/api/v1/users/me/passport/HUN').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('COUNTRY_NOT_FOUND');
    expect(queryRaw).not.toHaveBeenCalled();
  });

  it('answers foods of a malformed slug with 404 without a query', async () => {
    const res = await request(app).get('/api/v1/destinations/Not%20A%20Slug/foods');
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('DESTINATION_NOT_FOUND');
    expect(queryRaw).not.toHaveBeenCalled();
  });

  it('answers foods of an unknown destination with 404', async () => {
    queryRaw.mockResolvedValueOnce([]);
    const res = await request(app).get('/api/v1/destinations/atlantis/foods');
    expect(res.status).toBe(404);
  });

  it('returns city specialities with scope and reference, publicly cached', async () => {
    queryRaw.mockResolvedValueOnce([{ id: 'c1', country_code: 'TR', admin_region: 'İzmir Province' }]).mockResolvedValueOnce([
      { id: 'f1', name: 'Boyoz', description: 'Pastry.', source_url: 'https://en.wikipedia.org/wiki/Boyoz', image_url: null, image_attribution: null, scope: 'city' },
      { id: 'f3', name: 'Ödemiş Patatesi', description: 'Potato.', source_url: 'https://ci.turkpatent.gov.tr/cografi-isaretler/1', image_url: null, image_attribution: null, scope: 'region' },
      { id: 'f2', name: 'Baklava', description: 'Dessert.', source_url: null, image_url: null, image_attribution: null, scope: 'country' },
    ]);
    const res = await request(app).get('/api/v1/destinations/izmir/foods');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('public, max-age=300');
    expect(res.body.data).toEqual([
      { id: 'f1', name: 'Boyoz', description: 'Pastry.', scope: 'city', region: null, sourceUrl: 'https://en.wikipedia.org/wiki/Boyoz', imageUrl: null, imageAttribution: null, featuredRank: null },
      {
        id: 'f3', name: 'Ödemiş Patatesi', description: 'Potato.', scope: 'region', region: 'İzmir',
        sourceUrl: 'https://ci.turkpatent.gov.tr/cografi-isaretler/1', imageUrl: null, imageAttribution: null, featuredRank: null,
      },
      { id: 'f2', name: 'Baklava', description: 'Dessert.', scope: 'country', region: null, sourceUrl: null, imageUrl: null, imageAttribution: null, featuredRank: null },
    ]);
  });

  it('asks for city links, region links of the same admin region and unlinked country dishes, most local first', async () => {
    queryRaw.mockResolvedValueOnce([{ id: 'c9', country_code: 'TR', admin_region: 'Aydın' }]).mockResolvedValueOnce([]);
    await request(app).get('/api/v1/destinations/nazilli/foods');
    const [strings, ...values] = queryRaw.mock.calls[1] as [TemplateStringsArray, ...unknown[]];
    const sql = strings.join('?').replace(/\s+/g, ' ');
    expect(sql).toContain('FROM local_food_places p WHERE p.food_id = f.id AND p.city_id = ?::uuid AND NOT p.covers_region');
    expect(sql).toContain('p.covers_region AND l.country_code = f.country_code AND l.admin_region IS NOT NULL AND l.admin_region = ?');
    expect(sql).toContain("f.city_id IS NULL AND NOT EXISTS (SELECT 1 FROM local_food_places p WHERE p.food_id = f.id) THEN 'country'");
    expect(sql).toContain("CASE m.scope WHEN 'city' THEN 0 WHEN 'region' THEN 1 ELSE 2 END, f.name");
    // Before the featured_rank migration (the city query says the column is not there): the old
    // query, with empty fragments and no reference to the column.
    const fragments = values.filter((value) => typeof value === 'object' && value !== null) as { sql: string }[];
    expect(fragments.map((fragment) => fragment.sql)).toEqual(['', '']);
    expect(values.filter((value) => typeof value === 'string')).toEqual(['c9', 'c9', 'Aydın', 'TR']);
  });

  it('puts the dishes featured for the city first once the featured_rank column exists', async () => {
    queryRaw.mockResolvedValueOnce([{ id: 'c7', country_code: 'TR', admin_region: 'Aydın', ranked: true }]).mockResolvedValueOnce([
      { id: 'f1', name: 'Aydın İnciri', description: 'Fig.', source_url: null, image_url: null, image_attribution: null, scope: 'region', featured_rank: 1 },
      { id: 'f2', name: 'Aydın Yuvarlaması', description: 'Meatballs.', source_url: null, image_url: null, image_attribution: null, scope: 'region', featured_rank: null },
    ]);
    const res = await request(app).get('/api/v1/destinations/aydin/foods');
    expect(res.body.data.map((food: { name: string; featuredRank: number | null }) => [food.name, food.featuredRank])).toEqual([
      ['Aydın İnciri', 1],
      ['Aydın Yuvarlaması', null],
    ]);
    const [strings, ...values] = queryRaw.mock.calls[1] as [TemplateStringsArray, ...unknown[]];
    expect(strings.join('?')).toContain('ORDER BY ?CASE m.scope');
    const fragments = values.filter((value) => typeof value === 'object' && value !== null) as { sql: string }[];
    const text = fragments.map((fragment) => fragment.sql.replace(/\s+/g, ' ')).join(' | ');
    expect(text).toContain('SELECT p.featured_rank FROM local_food_places p WHERE p.food_id = f.id AND p.city_id = ?::uuid');
    expect(text).toContain('featured_rank ASC NULLS LAST,');
  });
});
