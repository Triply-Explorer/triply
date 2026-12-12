/**
 * Builds prisma/seed-data/countries.json and cities.json from downloaded open datasets.
 * Offline: reads local files only, never the network or a database.
 *
 *   npm run db:seed:build-data -- --source <dir> --mledoze-commit <sha>
 *
 * <dir> must contain the unmodified downloads listed in prisma/seed-data/SOURCES.md:
 * countries.json (mledoze), countryInfo.txt, admin1CodesASCII.txt, admin2Codes.txt, cities15000.txt (GeoNames).
 *
 * Cities: the 12 curated featured destinations, every GeoNames populated place with
 * population >= 100,000 (sections such as city districts coded PPLX excluded), every national
 * capital (PPLC) and all 81 Turkish provincial centres (PPLA/PPLC in TR), minus the verified city
 * subdivisions in scripts/seed-data/citySubdivisions.ts. GeoNames ids are the duplicate key;
 * slugs already published in the previous cities.json are kept.
 *
 * Rules: every value comes from a source file except the curated facts in
 * scripts/seed-data/featuredCities.ts and citySubdivisions.ts. Missing or conflicting data stops the build;
 * nothing is guessed. Wikidata ids are left null because none of the sources contains them.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import {
  type CitySeed,
  type CountrySeed,
  type SeedContinent,
  citySeedFileSchema,
  countrySeedFileSchema,
  validateCatalogSeed,
} from '../src/seed/catalogSeedData.js';
import { normalizeSearchText } from '../src/utils/searchNormalization.js';
import { generateCitySlug } from '../src/utils/slug.js';
import { CITY_SUBDIVISIONS } from './seed-data/citySubdivisions.js';
import { FEATURED_CITIES } from './seed-data/featuredCities.js';

const OUTPUT_DIR = new URL('../prisma/seed-data/', import.meta.url);
const GENERATED_BY = 'scripts/build-seed-data.ts';

const GEONAMES_CONTINENTS: Record<string, SeedContinent> = {
  AF: 'AFRICA',
  AN: 'ANTARCTICA',
  AS: 'ASIA',
  EU: 'EUROPE',
  NA: 'NORTH_AMERICA',
  OC: 'OCEANIA',
  SA: 'SOUTH_AMERICA',
};

const { values } = parseArgs({
  options: { source: { type: 'string' }, 'mledoze-commit': { type: 'string' } },
});
if (!values.source || !values['mledoze-commit'] || !/^[0-9a-f]{40}$/.test(values['mledoze-commit'])) {
  console.error('Usage: build-seed-data --source <dir> --mledoze-commit <40-char sha>');
  process.exit(1);
}
const sourceDir = values.source;
const mledozeCommit = values['mledoze-commit'];

const problems: string[] = [];
const notes: string[] = [];

function readSource(file: string): { text: string; sha256: string } {
  const buffer = readFileSync(join(sourceDir, file));
  return { text: buffer.toString('utf8'), sha256: createHash('sha256').update(buffer).digest('hex') };
}

function tsv(text: string): string[][] {
  return text
    .split('\n')
    .filter((line) => line.length > 0 && !line.startsWith('#'))
    .map((line) => line.replace(/\r$/, '').split('\t'));
}

const mledozeFile = readSource('countries.json');
const countryInfoFile = readSource('countryInfo.txt');
const admin1File = readSource('admin1CodesASCII.txt');
const admin2File = readSource('admin2Codes.txt');
const citiesFile = readSource('cities15000.txt');

// --- Countries: mledoze/countries (ODbL), ISO3 cross-checked with GeoNames countryInfo ---
interface MledozeCountry {
  cca2: string;
  cca3: string;
  name: { common: string };
}
const mledoze = JSON.parse(mledozeFile.text) as MledozeCountry[];
const countryInfo = new Map(tsv(countryInfoFile.text).map((row) => [row[0] ?? '', row]));

// GeoNames countryInfo columns: 5 capital, 8 continent, 10 currency code, 11 currency name, 15 languages.
const LANGUAGE_TAG = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;
const countries: CountrySeed[] = mledoze
  .map((entry): CountrySeed => {
    const geonames = countryInfo.get(entry.cca2);
    const geonamesIso3 = geonames?.[1];
    let iso3: string | null = entry.cca3;
    if (geonamesIso3 !== entry.cca3) {
      notes.push(`${entry.cca2}: ISO3 differs (mledoze ${entry.cca3}, GeoNames ${geonamesIso3 ?? 'none'}) -> stored as null`);
      iso3 = null;
    }
    const text = (index: number) => geonames?.[index]?.trim() || null;
    const currencyCode = text(10);
    const languages = (text(15) ?? '').split(',').map((tag) => tag.trim()).filter((tag) => tag !== '');
    const invalid = languages.filter((tag) => !LANGUAGE_TAG.test(tag));
    if (invalid.length > 0) notes.push(`${entry.cca2}: dropped language tags ${invalid.join(', ')}`);
    if (!geonames) notes.push(`${entry.cca2}: not in GeoNames countryInfo -> continent, capital, currency, languages empty`);
    return {
      code: entry.cca2,
      iso3,
      name: entry.name.common.trim(),
      continent: GEONAMES_CONTINENTS[text(8) ?? ''] ?? null,
      capital: text(5),
      currencyCode: currencyCode && /^[A-Z]{3}$/.test(currencyCode) ? currencyCode : null,
      currencyName: currencyCode ? text(11) : null,
      languages: [...new Set(languages.filter((tag) => LANGUAGE_TAG.test(tag)))],
    };
  })
  .sort((a, b) => a.code.localeCompare(b.code));
const countryCodes = new Set(countries.map((country) => country.code));
const countryContinent = new Map(countries.map((country) => [country.code, country.continent]));

// --- Cities: GeoNames cities15000 + admin1 codes (CC BY 4.0) ---
// cities15000 columns: 0 id, 1 name, 2 asciiname, 4 lat, 5 lng, 6 feature class, 7 feature code,
// 8 country, 10 admin1, 11 admin2, 14 population, 17 timezone.
const MIN_POPULATION = 100_000;
/** Populated places that are not cities of their own: sections (PPLX), historical, abandoned, destroyed. */
const EXCLUDED_FEATURE_CODES = new Set(['PPLX', 'PPLH', 'PPLQ', 'PPLW', 'PPLCH']);
const TURKISH_PROVINCES = 81;
/** Turkish provinces in East Thrace (admin1 codes 22 Edirne, 39 Kırklareli, 59 Tekirdağ): Europe. */
const TR_THRACE_ADMIN1 = new Set(['22', '39', '59']);
/**
 * Provinces on both sides of the Bosphorus/Dardanelles, by GeoNames admin2 (district) code:
 * the listed districts lie on the other side than the rest of the province.
 * Istanbul (34): the 14 districts of the Anatolian side are in Asia, all others in Europe.
 * Çanakkale (17): Gelibolu and Eceabat (Gallipoli peninsula) are in Europe, all others in Asia.
 */
const TR_SPLIT_PROVINCES: Record<string, { default: SeedContinent; other: SeedContinent; districts: Record<string, string> }> = {
  '34': {
    default: 'EUROPE',
    other: 'ASIA',
    districts: {
      '8521527': 'Adalar',
      '8521529': 'Atasehir',
      '7733235': 'Beykoz',
      '8521532': 'Cekmekoey',
      '7732501': 'Kadikoey',
      '7732506': 'Kartal',
      '7733238': 'Maltepe',
      '7732579': 'Pendik',
      '8521534': 'Sancaktepe',
      '7732583': 'Sultanbeyli',
      '8521537': 'Sile',
      '7732587': 'Tuzla',
      '7732588': 'UEmraniye',
      '7732589': 'UEskuedar',
    },
  },
  '17': { default: 'ASIA', other: 'EUROPE', districts: { '8632582': 'Gelibolu Ilcesi', '9538547': 'Eceabat' } },
};

const geonamesRows = tsv(citiesFile.text);
const geonamesCities = new Map(geonamesRows.map((row) => [Number(row[0]), row]));
const admin1 = new Map(tsv(admin1File.text).map((row) => [row[0] ?? '', row[1] ?? '']));
// admin2Codes columns: 0 code (CC.admin1.admin2), 1 name, 2 ascii name.
const admin2 = new Map(tsv(admin2File.text).map((row) => [row[0] ?? '', row[2] ?? '']));
for (const [province, split] of Object.entries(TR_SPLIT_PROVINCES)) {
  for (const [code, name] of Object.entries(split.districts)) {
    const found = admin2.get(`TR.${province}.${code}`);
    if (found !== name) problems.push(`admin2 TR.${province}.${code}: expected ${name}, GeoNames has ${found ?? 'nothing'}`);
  }
}

/** Published slugs never change: reuse the slug of every GeoNames id in the previous cities.json. */
const previousSlugs = new Map<number, string>();
try {
  // Only slug and GeoNames id are needed, so files from older seed formats are accepted too.
  const previous = z
    .object({ records: z.array(z.object({ slug: z.string(), geonamesId: z.number().int().positive() })) })
    .parse(JSON.parse(readFileSync(new URL('cities.json', OUTPUT_DIR), 'utf8')));
  for (const city of previous.records) previousSlugs.set(city.geonamesId, city.slug);
} catch {
  notes.push('no valid previous cities.json: all non-featured slugs generated');
}

function cityContinent(countryCode: string, admin1Code: string, admin2Code: string, timezone: string): SeedContinent | null {
  if (countryCode === 'RU' && timezone.startsWith('Asia/')) return 'ASIA';
  if (countryCode === 'TR' && TR_THRACE_ADMIN1.has(admin1Code)) return 'EUROPE';
  const split = countryCode === 'TR' ? TR_SPLIT_PROVINCES[admin1Code] : undefined;
  if (split) {
    // An unknown district would silently get the wrong side: stop instead.
    if (!admin2.has(`TR.${admin1Code}.${admin2Code}`)) return null;
    return admin2Code in split.districts ? split.other : split.default;
  }
  return countryContinent.get(countryCode) ?? null;
}

const featuredById = new Map(FEATURED_CITIES.map((featured) => [featured.geonamesId, featured]));
const isTurkishProvinceCenter = (row: string[]) => row[8] === 'TR' && (row[7] === 'PPLA' || row[7] === 'PPLC');
const subdivisionIds = new Set(CITY_SUBDIVISIONS.map((subdivision) => subdivision.geonamesId));
for (const subdivision of CITY_SUBDIVISIONS) {
  const row = geonamesCities.get(subdivision.geonamesId);
  const label = `subdivision ${subdivision.name} (GeoNames ${subdivision.geonamesId})`;
  if (!row) problems.push(`${label}: not in cities15000.txt`);
  else if (featuredById.has(subdivision.geonamesId) || row[7] === 'PPLC' || isTurkishProvinceCenter(row)) {
    problems.push(`${label}: featured cities, capitals and Turkish provincial centres are never excluded`);
  }
  if (!geonamesCities.has(subdivision.parentGeonamesId)) problems.push(`${label}: parent ${subdivision.parentGeonamesId} not in cities15000.txt`);
}
const selected = geonamesRows.filter((row) => {
  const id = Number(row[0]);
  if (featuredById.has(id)) return true;
  if (row[6] !== 'P' || EXCLUDED_FEATURE_CODES.has(row[7] ?? '') || subdivisionIds.has(id)) return false;
  return Number(row[14]) >= MIN_POPULATION || row[7] === 'PPLC' || isTurkishProvinceCenter(row);
});

const provinceCenters = new Set(selected.filter(isTurkishProvinceCenter).map((row) => row[10]));
if (provinceCenters.size !== TURKISH_PROVINCES) {
  problems.push(`expected ${TURKISH_PROVINCES} Turkish provincial centres, found ${provinceCenters.size}`);
}

// Featured first (fixed slugs), then previously published slugs, then Turkish provincial
// centres (the plain name for the Turkish audience: sinop, not sinop-tr), then by population
// (largest city gets the plain name), GeoNames id as tie-break: deterministic output.
const order = (row: string[]) =>
  featuredById.has(Number(row[0])) ? 0 : previousSlugs.has(Number(row[0])) ? 1 : isTurkishProvinceCenter(row) ? 2 : 3;
selected.sort((a, b) => order(a) - order(b) || Number(b[14]) - Number(a[14]) || Number(a[0]) - Number(b[0]));

const takenSlugs = new Set<string>();
const cities: CitySeed[] = [];
for (const featured of FEATURED_CITIES) {
  if (!geonamesCities.has(featured.geonamesId)) problems.push(`${featured.slug}: GeoNames id ${featured.geonamesId} not found in cities15000.txt`);
}
for (const row of selected) {
  const [id = '', geoName = '', asciiName = '', , lat = '', lng = '', featureClass, featureCode, countryCode = '', , admin1Code = '', admin2Code = '', , , population = '', , , timezone = ''] = row;
  const geonamesId = Number(id);
  const featured = featuredById.get(geonamesId);
  const label = featured?.slug ?? `GeoNames ${geonamesId} (${geoName})`;

  if (!countryCodes.has(countryCode)) {
    notes.push(`${label}: country ${countryCode} not in the country list -> skipped`);
    continue;
  }
  if (featured) {
    if (countryCode !== featured.countryCode) problems.push(`${label}: GeoNames country is ${countryCode}, curated ${featured.countryCode}`);
    if (featureClass !== 'P') problems.push(`${label}: GeoNames feature class ${featureClass} is not a populated place`);
    if (normalizeSearchText(asciiName) !== normalizeSearchText(featured.name) && normalizeSearchText(geoName) !== normalizeSearchText(featured.name)) {
      notes.push(`${label}: display name "${featured.name}" differs from GeoNames "${geoName}"`);
    }
  }

  const name = featured?.name ?? geoName.trim();
  const continent = featured?.continent ?? cityContinent(countryCode, admin1Code, admin2Code, timezone);
  if (!continent) {
    problems.push(`${label}: no continent for ${countryCode}`);
    continue;
  }
  // Seats of uninhabited sub-Antarctic territories (TF, GS): no frontend continent label.
  if (continent === 'ANTARCTICA') {
    notes.push(`${label}: continent ANTARCTICA -> skipped`);
    continue;
  }
  if (featured?.continent && featured.continent !== countryContinent.get(countryCode)) {
    notes.push(`${label}: continent ${featured.continent} (curated) instead of country continent ${countryContinent.get(countryCode)}`);
  }

  let slug: string;
  try {
    slug = generateCitySlug(
      {
        name,
        countryCode,
        adminRegion: admin1.get(`${countryCode}.${admin1Code}`) ?? null,
        geonamesId,
        curatedSlug: featured?.slug ?? null,
        existingSlug: featured ? null : (previousSlugs.get(geonamesId) ?? null),
      },
      (candidate) => takenSlugs.has(candidate),
    );
  } catch (error) {
    problems.push(`${label}: ${error instanceof Error ? error.message : String(error)}`);
    continue;
  }
  if (takenSlugs.has(slug)) {
    problems.push(`${label}: slug ${slug} is used twice`);
    continue;
  }
  takenSlugs.add(slug);
  // The frontend slug must also be what the slug algorithm produces from the display name.
  if (featured && generateCitySlug({ name, countryCode }, () => false) !== featured.slug) {
    problems.push(`${label}: slug algorithm does not produce ${featured.slug}`);
  }

  const regionName = admin1.get(`${countryCode}.${admin1Code}`)?.trim();
  // Local spelling only when GeoNames' primary name is the display name with diacritics (İzmir).
  const localName = geoName !== name && normalizeSearchText(geoName) === normalizeSearchText(name) ? geoName : null;
  const populationValue = Number(population);

  cities.push({
    slug,
    name,
    localName,
    countryCode,
    adminRegion: regionName || null,
    continent,
    latitude: Number(lat),
    longitude: Number(lng),
    timezone,
    description: featured?.description ?? null,
    geonamesId,
    wikidataId: null,
    population: Number.isSafeInteger(populationValue) && populationValue > 0 ? populationValue : null,
    isCapital: featureCode === 'PPLC',
    isFeatured: featured !== undefined,
  });
}
for (const [geonamesId, slug] of previousSlugs) {
  if (!cities.some((city) => city.geonamesId === geonamesId)) problems.push(`previously published ${slug} (GeoNames ${geonamesId}) is no longer selected`);
}

if (problems.length > 0) {
  console.error(`Build stopped, nothing written:\n- ${problems.join('\n- ')}`);
  process.exit(1);
}

const retrieved = new Date().toISOString().slice(0, 10);
const geonamesSources = [
  { file: 'countryInfo.txt', data: countryInfoFile },
  { file: 'admin1CodesASCII.txt', data: admin1File },
  { file: 'admin2Codes.txt', data: admin2File },
  { file: 'cities15000.zip (cities15000.txt)', data: citiesFile },
].map(({ file, data }) => ({
  name: `GeoNames ${file}`,
  license: 'CC BY 4.0',
  url: 'https://download.geonames.org/export/dump/',
  version: `retrieved ${retrieved}, sha256 ${data.sha256}`,
}));

const countryFile = countrySeedFileSchema.parse({
  generatedBy: GENERATED_BY,
  sources: [
    {
      name: 'mledoze/countries countries.json',
      license: 'ODbL 1.0',
      url: 'https://github.com/mledoze/countries',
      version: `commit ${mledozeCommit}, sha256 ${mledozeFile.sha256}`,
    },
    geonamesSources[0],
  ],
  records: countries,
});
const cityFile = citySeedFileSchema.parse({
  generatedBy: GENERATED_BY,
  sources: [
    ...geonamesSources,
    {
      name: 'Wikidata (evidence for the excluded city subdivisions, scripts/seed-data/citySubdivisions.ts)',
      license: 'CC0 1.0',
      url: 'https://query.wikidata.org/',
      version: 'queried 2026-12-12',
    },
  ],
  records: cities,
});
validateCatalogSeed({ countries: countryFile.records, cities: cityFile.records });

writeFileSync(new URL('countries.json', OUTPUT_DIR), `${JSON.stringify(countryFile, null, 2)}\n`);
writeFileSync(new URL('cities.json', OUTPUT_DIR), `${JSON.stringify(cityFile, null, 2)}\n`);
const count = (predicate: (city: CitySeed) => boolean) => cities.filter(predicate).length;
console.log(
  `Wrote ${countries.length} countries and ${cities.length} cities ` +
    `(featured ${count((c) => c.isFeatured)}, capitals ${count((c) => c.isCapital)}, ` +
    `TR provincial centres ${provinceCenters.size}, population >= ${MIN_POPULATION}: ${count((c) => (c.population ?? 0) >= MIN_POPULATION)}, ` +
    `subdivisions excluded ${CITY_SUBDIVISIONS.length}).`,
);
if (notes.length > 0) console.log(`Notes:\n- ${notes.join('\n- ')}`);
