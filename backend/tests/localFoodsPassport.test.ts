/**
 * Offline tests for local foods and the passport: the curated seed file, validation and route
 * protection. The database is mocked; the SQL runs in
 * tests/integration/foodsPassport.db.test.ts.
 */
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

  it('links every dish to an English Wikipedia lookup over https', () => {
    for (const food of foods) expect(food.sourceUrl).toMatch(/^https:\/\/en\.wikipedia\.org\/wiki\/Special:Search\?/);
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
    queryRaw.mockResolvedValueOnce([{ id: 'c1', country_code: 'TR' }]).mockResolvedValueOnce([
      { id: 'f1', name: 'Boyoz', description: 'Pastry.', source_url: 'https://en.wikipedia.org/wiki/Boyoz', image_url: null, image_attribution: null, is_city: true },
      { id: 'f2', name: 'Baklava', description: 'Dessert.', source_url: null, image_url: null, image_attribution: null, is_city: false },
    ]);
    const res = await request(app).get('/api/v1/destinations/izmir/foods');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('public, max-age=300');
    expect(res.body.data).toEqual([
      { id: 'f1', name: 'Boyoz', description: 'Pastry.', scope: 'city', sourceUrl: 'https://en.wikipedia.org/wiki/Boyoz', imageUrl: null, imageAttribution: null },
      { id: 'f2', name: 'Baklava', description: 'Dessert.', scope: 'country', sourceUrl: null, imageUrl: null, imageAttribution: null },
    ]);
  });
});
