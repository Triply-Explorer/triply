import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { diffRows, findConflicts } from '../src/seed/catalogSeed.js';
import {
  CONTINENT_LABELS,
  type CatalogSeed,
  SeedValidationError,
  citySeedSchema,
  countrySeedSchema,
  loadCatalogSeed,
  toCityRow,
  toCountryRow,
  validateCatalogSeed,
} from '../src/seed/catalogSeedData.js';
import { FRONTEND_DESTINATION_SLUGS, generateCitySlug } from '../src/utils/slug.js';
import { CITY_SUBDIVISIONS } from '../scripts/seed-data/citySubdivisions.js';

// Offline checks of the committed seed files and the pure seed logic. No database.
const dir = new URL('../prisma/seed-data/', import.meta.url);
const seed = loadCatalogSeed(fileURLToPath(new URL('countries.json', dir)), fileURLToPath(new URL('cities.json', dir)));

const FRONTEND_LABELS = ['Europe', 'Asia', 'North America', 'South America', 'Africa', 'Oceania'];

describe('committed seed data', () => {
  it('contains all 250 countries and the 12 featured cities', () => {
    expect(seed.countries).toHaveLength(250);
    expect(seed.cities.filter((c) => c.isFeatured).map((c) => c.slug).sort()).toEqual([...FRONTEND_DESTINATION_SLUGS].sort());
  });

  it('covers cities >= 100,000, national capitals and all 81 Turkish provincial centres', () => {
    expect(seed.cities.length).toBeGreaterThan(5_000);
    expect(seed.cities.filter((c) => (c.population ?? 0) >= 100_000).length).toBeGreaterThan(5_000);
    const capitals = seed.cities.filter((c) => c.isCapital);
    expect(capitals.length).toBeGreaterThan(200);
    expect(new Set(capitals.map((c) => c.countryCode)).size).toBe(capitals.length);
    expect(capitals.map((c) => c.slug)).toEqual(expect.arrayContaining(['ankara', 'paris', 'london', 'tokyo', 'cairo', 'rome']));
    const turkish = seed.cities.filter((c) => c.countryCode === 'TR');
    const regions = new Set(turkish.filter((c) => c.adminRegion !== null).map((c) => c.adminRegion));
    expect(regions.size).toBe(81);
    expect(turkish.map((c) => c.slug)).toEqual(expect.arrayContaining(['ankara', 'bayburt', 'tunceli', 'ardahan', 'artvin']));
  });

  it('excludes the verified city subdivisions and nothing that must stay', () => {
    const ids = new Set(seed.cities.map((c) => c.geonamesId));
    expect(CITY_SUBDIVISIONS.length).toBeGreaterThan(0);
    for (const subdivision of CITY_SUBDIVISIONS) {
      expect(ids.has(subdivision.geonamesId), subdivision.name).toBe(false);
      expect(ids.has(subdivision.parentGeonamesId), `parent of ${subdivision.name}`).toBe(true);
      expect(subdivision.wikidata.length, subdivision.name).toBeGreaterThan(0);
    }
    const slugs = seed.cities.map((c) => c.slug);
    expect(slugs).not.toContain('manhattan');
    expect(slugs).not.toContain('paris-15-vaugirard');
    expect(slugs).not.toContain('mokotow');
    expect(slugs).toEqual(expect.arrayContaining(['musashino', 'kawasaki', 'giza']));
  });

  it('keeps unpublished slugs short: plain name, then name-country', () => {
    const bySlug = new Map(seed.cities.map((c) => [c.slug, c]));
    expect(bySlug.get('sinop')?.countryCode).toBe('TR');
    expect(bySlug.get('sinop-br')?.countryCode).toBe('BR');
    expect(bySlug.get('london-ca')?.countryCode).toBe('CA');
    expect(seed.cities.filter((c) => c.countryCode === 'TR').every((c) => !c.slug.endsWith('-tr'))).toBe(true);
    expect(seed.cities.filter((c) => /-\d+$/.test(c.slug))).toEqual([]);
  });

  it('puts Turkish cities on the right side of the Bosphorus and the Dardanelles', () => {
    const continent = (slug: string) => seed.cities.find((c) => c.slug === slug)?.continent;
    expect(['istanbul', 'esenyurt', 'beylikduzu', 'edirne', 'tekirdag', 'kirklareli', 'corlu'].map(continent)).toEqual(
      Array(7).fill('EUROPE'),
    );
    expect(['uskudar', 'maltepe', 'sultanbeyli', 'canakkale', 'ankara', 'izmir'].map(continent)).toEqual(Array(6).fill('ASIA'));
  });

  it('enriches countries from GeoNames countryInfo', () => {
    const tr = seed.countries.find((c) => c.code === 'TR')!;
    expect(tr).toMatchObject({ continent: 'ASIA', capital: 'Ankara', currencyCode: 'TRY' });
    expect(tr.languages[0]).toBe('tr-TR');
    expect(seed.countries.filter((c) => c.continent !== null).length).toBe(250);
    expect(seed.countries.filter((c) => c.currencyCode !== null).length).toBeGreaterThan(240);
  });

  it('keeps the frontend slugs reproducible from the display names', () => {
    const taken = new Set<string>();
    for (const city of seed.cities.filter((c) => c.isFeatured)) {
      expect(generateCitySlug({ name: city.name, countryCode: city.countryCode }, (s) => taken.has(s))).toBe(city.slug);
      taken.add(city.slug);
    }
  });

  it('maps every city to a frontend-confirmed continent label', () => {
    for (const city of seed.cities) expect(FRONTEND_LABELS).toContain(CONTINENT_LABELS[city.continent]);
  });

  it.each([
    ['istanbul', 745044, 'EUROPE', 'Europe/Istanbul', 'TR'],
    ['izmir', 311046, 'ASIA', 'Europe/Istanbul', 'TR'],
    ['new-york', 5128581, 'NORTH_AMERICA', 'America/New_York', 'US'],
    ['rio-de-janeiro', 3451190, 'SOUTH_AMERICA', 'America/Sao_Paulo', 'BR'],
    ['sydney', 2147714, 'OCEANIA', 'Australia/Sydney', 'AU'],
    ['cairo', 360630, 'AFRICA', 'Africa/Cairo', 'EG'],
  ])('has the sourced metadata for %s', (slug, geonamesId, continent, timezone, countryCode) => {
    expect(seed.cities.find((c) => c.slug === slug)).toMatchObject({ geonamesId, continent, timezone, countryCode });
  });

  it('never invents identifiers or local names', () => {
    expect(seed.cities.every((c) => c.wikidataId === null)).toBe(true);
    expect(seed.cities.filter((c) => c.localName !== null).map((c) => [c.slug, c.localName])).toEqual([['izmir', 'İzmir']]);
    expect(seed.countries.find((c) => c.code === 'XK')?.iso3).toBeNull();
  });

  it('gives every featured city an original description', () => {
    for (const city of seed.cities.filter((c) => c.isFeatured)) expect(city.description?.length).toBeGreaterThan(40);
    expect(seed.cities.filter((c) => !c.isFeatured).every((c) => c.description === null)).toBe(true);
  });

  it('builds search names with the shared normalization', () => {
    expect(toCountryRow(seed.countries.find((c) => c.code === 'TR')!).search_name).toBe('turkiye');
    expect(toCityRow(seed.cities.find((c) => c.slug === 'izmir')!).search_name).toBe('izmir');
    expect(toCityRow(seed.cities.find((c) => c.slug === 'new-york')!).search_name).toBe('new york');
  });
});

describe('seed validation', () => {
  const tiny = (): CatalogSeed => structuredClone({ countries: seed.countries, cities: seed.cities });

  it.each([
    { code: 'tr', iso3: 'TUR', name: 'X' },
    { code: 'TR', iso3: 'TU', name: 'X' },
    { code: 'TR', iso3: null, name: ' Türkiye' },
    { code: 'TR', iso3: null, name: 'Tü​rkiye' },
    { code: 'TR', iso3: null, name: '' },
  ])('rejects the invalid country %j', (country) => {
    expect(countrySeedSchema.safeParse(country).success).toBe(false);
  });

  it.each([
    ['latitude', 91],
    ['longitude', -181],
    ['timezone', 'Mars/Olympus'],
    ['slug', 'New-York'],
    ['geonamesId', 0],
    ['wikidataId', 'Q0'],
    ['continent', 'Europe'],
    ['description', '   '],
  ])('rejects a city with an invalid %s', (field, value) => {
    const city = { ...seed.cities[0], [field]: value };
    expect(citySeedSchema.safeParse(city).success).toBe(false);
  });

  it('rejects duplicates, unknown countries and missing frontend cities', () => {
    const data = tiny();
    data.cities.push({ ...data.cities[0]! });
    data.cities[1] = { ...data.cities[1]!, countryCode: 'ZZ' };
    data.cities = data.cities.filter((c) => c.slug !== 'kyoto');
    data.countries.push({ ...data.countries[0]!, code: 'QQ' });
    try {
      validateCatalogSeed(data);
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(SeedValidationError);
      const text = (error as SeedValidationError).problems.join('\n');
      expect(text).toMatch(/duplicate city slug/);
      expect(text).toMatch(/duplicate city GeoNames id/);
      expect(text).toMatch(/duplicate country name/);
      expect(text).toMatch(/unknown country ZZ/);
      expect(text).toMatch(/missing frontend destinations: kyoto/);
    }
  });
});

describe('seed plan', () => {
  const rows = [
    { code: 'TR', name: 'Türkiye' },
    { code: 'FR', name: 'France' },
    { code: 'DE', name: 'Germany' },
  ];

  it('classifies create, update, unchanged and untouched rows', () => {
    const existing = new Map<string, Record<string, unknown>>([
      ['TR', { code: 'TR', name: 'Türkiye' }],
      ['FR', { code: 'FR', name: 'French Republic' }],
      ['XK', { code: 'XK', name: 'Kosovo' }],
    ]);
    const plan = diffRows(rows, existing, (r) => r.code, ['name']);
    expect(plan.create.map((r) => r.code)).toEqual(['DE']);
    expect(plan.update).toEqual([{ key: 'FR', changedColumns: ['name'], row: rows[1] }]);
    expect(plan.unchanged).toBe(1);
    expect(plan.notInSeed).toBe(1);
  });

  it('treats null and undefined as equal and compares numbers exactly', () => {
    const plan = diffRows([{ k: 'a', x: null, y: 41.01384 }], new Map([['a', { x: undefined, y: 41.01384 }]]), (r) => r.k, ['x', 'y']);
    expect(plan.unchanged).toBe(1);
  });

  it('reports conflicts instead of renaming slugs or stealing names', () => {
    const country = toCountryRow(seed.countries.find((c) => c.code === 'TR')!);
    const city = toCityRow(seed.cities.find((c) => c.slug === 'istanbul')!);
    const conflicts = findConflicts(
      [country],
      [city],
      [{ code: 'TX', iso3: 'TUR', name: 'Türkiye' }],
      [
        { slug: 'constantinople', geonames_id: 745044, wikidata_id: null },
        { slug: 'istanbul', geonames_id: 1, wikidata_id: null },
      ],
    );
    expect(conflicts).toHaveLength(4);
  });
});
