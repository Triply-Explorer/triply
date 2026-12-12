/**
 * Opt-in HTTP integration suite for the catalog API (npm run test:db, local disposable DB only).
 * The app's Prisma client is replaced by one connected to TRIPLY_TEST_DATABASE_URL, the
 * seed is applied once, and every endpoint is exercised with real SQL. The catalog tables
 * are emptied again afterwards.
 */
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { applyCatalogSeed } from '../../src/seed/catalogSeed.js';
import { loadCatalogSeed } from '../../src/seed/catalogSeedData.js';
import { buildCitySearchName } from '../../src/utils/searchNormalization.js';
import { FRONTEND_DESTINATION_SLUGS } from '../../src/utils/slug.js';
import { TEST_DATABASE_URL_VARIABLE, readLocalTestDatabaseUrl } from './localTestDatabase.js';

const connectionString = readLocalTestDatabaseUrl();
if (connectionString === undefined) {
  throw new Error(`${TEST_DATABASE_URL_VARIABLE} must be set to run the database integration suite.`);
}
// env.ts requires DATABASE_URL; the real client below never uses it.
process.env['DATABASE_URL'] = 'postgresql://unused:unused@127.0.0.1:1/unused_test';

const testPrisma = vi.hoisted(async () => {
  const { PrismaPg } = await import('@prisma/adapter-pg');
  const { PrismaClient } = await import('../../src/generated/prisma/client.js');
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env['TRIPLY_TEST_DATABASE_URL'] }) });
});
vi.mock('../../src/config/database.js', async () => ({ prisma: await testPrisma, disconnectDatabase: vi.fn() }));

const { app } = await import('../../src/app.js');

const client = new pg.Client({ connectionString });
const dir = new URL('../../prisma/seed-data/', import.meta.url);
const fullSeed = loadCatalogSeed(fileURLToPath(new URL('countries.json', dir)), fileURLToPath(new URL('cities.json', dir)));
// The expectations below are written for a small, known catalog: all countries, the 12 featured cities.
const seed = { countries: fullSeed.countries, cities: fullSeed.cities.filter((city) => city.isFeatured) };

async function emptyCatalog(): Promise<void> {
  await client.query('DELETE FROM cities');
  await client.query('DELETE FROM countries');
}

async function get(path: string): Promise<request.Response> {
  return request(app).get(path);
}

async function slugs(path: string): Promise<string[]> {
  const res = await get(path);
  expect(res.status).toBe(200);
  return res.body.data.map((d: { id: string }) => d.id);
}

describe('catalog API against PostgreSQL', () => {
  beforeAll(async () => {
    await client.connect();
    const { rows } = await client.query<{ n: number }>('SELECT (SELECT count(*) FROM countries) + (SELECT count(*) FROM cities) AS n');
    if (Number(rows[0]!.n) !== 0) {
      throw new Error('The test database catalog is not empty; use a fresh disposable database.');
    }
    await applyCatalogSeed(client, seed);
    // A 13th city without a description, with Turkish letters in its local name.
    await client.query(
      `INSERT INTO cities (slug, country_code, name, local_name, search_name, continent, latitude, longitude, timezone)
       VALUES ('eskisehir', 'TR', 'Eskisehir', 'Eskişehir', $1, 'ASIA', 39.77667, 30.52056, 'Europe/Istanbul')`,
      [buildCitySearchName('Eskisehir', 'Eskişehir')],
    );
  });

  afterAll(async () => {
    await emptyCatalog();
    await client.end();
    await (await testPrisma).$disconnect();
  });

  describe('GET /destinations', () => {
    it('lists every destination sorted by name with page meta', async () => {
      const res = await get('/api/v1/destinations?limit=100');

      expect(res.status).toBe(200);
      expect(res.body.meta).toEqual({ page: 1, limit: 100, total: 13, totalPages: 1 });
      const ids = res.body.data.map((d: { id: string }) => d.id);
      expect(ids).toEqual([
        'cairo', 'cape-town', 'eskisehir', 'istanbul', 'izmir', 'kyoto', 'london',
        'new-york', 'paris', 'rio-de-janeiro', 'rome', 'sydney', 'tokyo',
      ]);
      expect(ids).toEqual(expect.arrayContaining([...FRONTEND_DESTINATION_SLUGS]));
    });

    it('returns the frontend Destination shape with correct labels', async () => {
      const res = await get('/api/v1/destinations?limit=100');
      const bySlug = new Map(res.body.data.map((d: { id: string }) => [d.id, d]));

      expect(bySlug.get('istanbul')).toMatchObject({ name: 'Istanbul', country: 'Türkiye', countryCode: 'TR', continent: 'Europe' });
      expect(bySlug.get('izmir')).toMatchObject({ country: 'Türkiye', continent: 'Asia' });
      expect(bySlug.get('new-york')).toMatchObject({ country: 'United States', continent: 'North America' });
      expect(bySlug.get('rio-de-janeiro')).toMatchObject({ continent: 'South America' });
      expect(bySlug.get('sydney')).toMatchObject({ continent: 'Oceania' });
      expect(bySlug.get('cairo')).toMatchObject({ continent: 'Africa' });
      expect(bySlug.get('eskisehir')).toMatchObject({ description: 'Eskisehir is a city in Türkiye.' });
      for (const destination of res.body.data) {
        expect(Object.keys(destination).sort()).toEqual(
          ['continent', 'country', 'countryCode', 'description', 'id', 'latitude', 'longitude', 'name'],
        );
        expect(typeof destination.latitude).toBe('number');
        expect(destination.description.length).toBeGreaterThan(0);
      }
    });

    it.each([
      ['İzmir', ['izmir']],
      ['IZMIR', ['izmir']],
      ['ızmir', ['izmir']],
      ['  iZMİR  ', ['izmir']],
      ['ESKİŞEHİR', ['eskisehir']],
      ['eskişehir', ['eskisehir']],
      ['İSTANBUL', ['istanbul']],
      ['Türkiye', ['eskisehir', 'istanbul', 'izmir']],
      ['TURKIYE', ['eskisehir', 'istanbul', 'izmir']],
      ['japan', ['kyoto', 'tokyo']],
      ['NEW   york', ['new-york']],
      ['Kyōto', ['kyoto']],
    ])('finds q=%j by city, local or country name', async (q, expected) => {
      expect(await slugs(`/api/v1/destinations?q=${encodeURIComponent(q)}`)).toEqual(expected);
    });

    it('lists names starting with the search text first', async () => {
      expect(await slugs('/api/v1/destinations?q=to')).toEqual(['tokyo', 'cape-town', 'kyoto']);
      expect(await slugs('/api/v1/destinations?q=to&sort=name')).toEqual(['cape-town', 'kyoto', 'tokyo']);
    });

    it.each(['zzz', '%', '_', "'; DROP TABLE cities; --"])('returns an empty list for q=%j', async (q) => {
      const res = await get(`/api/v1/destinations?q=${encodeURIComponent(q)}`);
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ success: true, data: [], meta: { page: 1, limit: 20, total: 0, totalPages: 0 } });
    });

    it('combines search, country and continent filters with AND', async () => {
      expect(await slugs('/api/v1/destinations?country=tr')).toEqual(['eskisehir', 'istanbul', 'izmir']);
      expect(await slugs('/api/v1/destinations?country=TR&continent=asia')).toEqual(['eskisehir', 'izmir']);
      expect(await slugs('/api/v1/destinations?q=iz&country=TR')).toEqual(['izmir']);
      expect(await slugs('/api/v1/destinations?q=iz&country=FR')).toEqual([]);
      expect(await slugs('/api/v1/destinations?continent=europe')).toEqual(['istanbul', 'london', 'paris', 'rome']);
      expect(await slugs('/api/v1/destinations?continent=antarctica')).toEqual([]);
      expect(await slugs('/api/v1/destinations?country=XX')).toEqual([]);
    });

    it('sorts by -name and by country with stable tie-breaks', async () => {
      const byName = await slugs('/api/v1/destinations?limit=100');
      expect(await slugs('/api/v1/destinations?limit=100&sort=-name')).toEqual([...byName].reverse());
      expect(await slugs('/api/v1/destinations?limit=100&sort=country')).toEqual([
        'sydney', 'rio-de-janeiro', 'cairo', 'paris', 'rome', 'kyoto', 'tokyo',
        'cape-town', 'eskisehir', 'istanbul', 'izmir', 'london', 'new-york',
      ]);
    });

    it('pages without gaps or duplicates', async () => {
      const all = await slugs('/api/v1/destinations?limit=100&sort=country');
      const pages: string[] = [];
      for (let page = 1; page <= 3; page++) {
        const res = await get(`/api/v1/destinations?limit=5&page=${page}&sort=country`);
        expect(res.body.meta).toEqual({ page, limit: 5, total: 13, totalPages: 3 });
        pages.push(...res.body.data.map((d: { id: string }) => d.id));
      }
      expect(pages).toEqual(all);
      const beyond = await get('/api/v1/destinations?limit=5&page=4');
      expect(beyond.status).toBe(200);
      expect(beyond.body.data).toEqual([]);
    });

    it('rejects invalid input with 400 before querying', async () => {
      const res = await get('/api/v1/destinations?limit=500&country=TUR&continent=mars');
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('VALIDATION_ERROR');
      expect(res.body.details).toHaveLength(3);
    });
  });

  describe('featured, population and country fields', () => {
    it('filters featured destinations and sorts by population (unknown last)', async () => {
      expect(await slugs('/api/v1/destinations?featured=false')).toEqual(['eskisehir']);
      const byPopulation = await slugs('/api/v1/destinations?sort=-population&limit=3');
      expect(byPopulation).toEqual(['istanbul', 'tokyo', 'cairo']);
      expect((await slugs('/api/v1/destinations?sort=-population&limit=100')).at(-1)).toBe('eskisehir');
      expect(await slugs('/api/v1/destinations?featured=true&country=jp&sort=population')).toEqual(['kyoto', 'tokyo']);
      expect(await slugs('/api/v1/destinations?featured=true&continent=europe&sort=-population&page=2&limit=2')).toEqual(['rome', 'paris']);
    });

    it('returns population and flags in the detail and enriched countries', async () => {
      const paris = (await get('/api/v1/destinations/paris')).body.data;
      expect(paris).toMatchObject({ population: 2138551, isCapital: true, isFeatured: true });
      const res = await get('/api/v1/countries?continent=europe&q=france');
      expect(res.body.data).toEqual([
        { code: 'FR', name: 'France', continent: 'Europe', destinationCount: 1, capital: 'Paris', currency: { code: 'EUR', name: 'Euro' }, languages: expect.arrayContaining(['fr-FR']), flagEmoji: '🇫🇷' },
      ]);
      expect((await get('/api/v1/countries?continent=oceania&hasDestinations=true')).body.data.map((c: { code: string }) => c.code)).toEqual(['AU']);
    });
  });

  describe('GET /destinations/:slug', () => {
    it('returns the detail of a seeded destination', async () => {
      const res = await get('/api/v1/destinations/istanbul');

      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({
        id: 'istanbul',
        name: 'Istanbul',
        country: 'Türkiye',
        countryCode: 'TR',
        continent: 'Europe',
        timezone: 'Europe/Istanbul',
        population: 15701602,
        isCapital: false,
        isFeatured: true,
        images: [],
        localFoods: [],
      });
      expect(res.body.data.description.length).toBeGreaterThan(0);
    });

    it('falls back to a generated description', async () => {
      const res = await get('/api/v1/destinations/eskisehir');
      expect(res.body.data).toMatchObject({ localName: 'Eskişehir', description: 'Eskisehir is a city in Türkiye.' });
    });

    it.each(FRONTEND_DESTINATION_SLUGS)('serves the frontend slug %s', async (slug) => {
      const res = await get(`/api/v1/destinations/${slug}`);
      expect(res.status).toBe(200);
      expect(res.body.data.id).toBe(slug);
    });

    it.each(['atlantis', 'Izmir', '%C4%B0zmir'])('returns 404 DESTINATION_NOT_FOUND for %s', async (slug) => {
      const res = await get(`/api/v1/destinations/${slug}`);
      expect(res.status).toBe(404);
      expect(res.body).toEqual({ success: false, message: 'Destination not found', code: 'DESTINATION_NOT_FOUND', stack: expect.any(String) });
    });
  });

  describe('GET /countries', () => {
    it('returns all 250 countries sorted by name', async () => {
      const res = await get('/api/v1/countries');

      expect(res.status).toBe(200);
      expect(res.body.meta).toEqual({ total: 250 });
      expect(res.body.data[0]).toMatchObject({ code: 'AF', name: 'Afghanistan', continent: 'Asia', destinationCount: 0, capital: 'Kabul', flagEmoji: '🇦🇫' });
      expect(res.body.data.find((c: { code: string }) => c.code === 'TR')).toEqual({
        code: 'TR', name: 'Türkiye', continent: 'Asia', destinationCount: 3, capital: 'Ankara',
        currency: { code: 'TRY', name: 'Lira' }, languages: expect.arrayContaining(['tr-TR']), flagEmoji: '🇹🇷',
      });
    });

    it('lists only countries with destinations, by destination count', async () => {
      const res = await get('/api/v1/countries?hasDestinations=true&sort=-destinationCount');

      expect(res.body.meta).toEqual({ total: 10 });
      expect(res.body.data.map((c: { code: string; destinationCount: number }) => `${c.code}:${c.destinationCount}`)).toEqual([
        'TR:3', 'JP:2', 'AU:1', 'BR:1', 'EG:1', 'FR:1', 'IT:1', 'ZA:1', 'GB:1', 'US:1',
      ]);
    });

    it.each([
      ['TÜRK', ['TC', 'TM', 'TR']],
      ['IVORY', ['CI']],
      ['zzz', []],
    ])('searches q=%j', async (q, expected) => {
      const res = await get(`/api/v1/countries?q=${encodeURIComponent(q)}`);
      expect(res.status).toBe(200);
      expect(res.body.data.map((c: { code: string }) => c.code).sort()).toEqual([...expected].sort());
    });
  });
});
