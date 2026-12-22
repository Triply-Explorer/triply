/**
 * The real data Triply AI may use. The model never names a place itself: it picks references
 * ("P12", "F3") from the candidates listed here, and every name, address and coordinate in a
 * proposal is copied from this data, never from the model's text.
 *
 * Places come from Geoapify / OpenStreetMap (places.service, cached for 24 h), dishes from the
 * curated local-food catalog, cities and countries from the destination catalog.
 */
import { prisma } from '../../config/database.js';
import { Prisma } from '../../generated/prisma/client.js';
import { ExternalServiceError } from '../../integrations/externalServiceError.js';
import type { SupportedPlaceCategory } from '../../integrations/geoapify/geoapify.client.js';
import { AppError } from '../../utils/AppError.js';
import { listDestinationFoods } from '../localFood.service.js';
import { getDestinationPlaces } from '../places.service.js';

export interface CityInfo {
  slug: string;
  name: string;
  countryCode: string;
  countryName: string;
  adminRegion: string | null;
  latitude: number;
  longitude: number;
  population: number | null;
  isCapital: boolean;
  description: string | null;
}

export type CandidateCategory = SupportedPlaceCategory | 'local-food';

export interface Candidate {
  /** Short reference the model cites: P… for places, F… for dishes. */
  ref: string;
  citySlug: string;
  name: string;
  category: CandidateCategory;
  /** Factual text from the source (OpenStreetMap description or the food catalog). */
  description: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  attribution: string;
}

export interface CandidateSet {
  list: Candidate[];
  byRef: Map<string, Candidate>;
  /** Cities whose place search was not available (no key, provider down): only dishes there. */
  placesUnavailable: string[];
}

/** Cities sent to the model for a country-only request. */
export const COUNTRY_CITY_LIMIT = 30;
/** Places per city: sights (one search per category, an equal share of SIGHTS_LIMIT each) and food and drink. */
const SIGHT_CATEGORIES: SupportedPlaceCategory[] = ['attraction', 'historic', 'museum', 'nature'];
const SIGHTS_LIMIT = 40;
const FOOD_PLACES_LIMIT = 15;
const SIGHTS_RADIUS_M = 10_000;
const FOOD_PLACES_RADIUS_M = 3_000;
const FOODS_PER_CITY = 8;

interface CityRow {
  slug: string;
  name: string;
  country_code: string;
  country_name: string;
  admin_region: string | null;
  latitude: number;
  longitude: number;
  population: number | null;
  is_capital: boolean;
  description: string | null;
}

const CITY_COLUMNS = Prisma.sql`
  c.slug, c.name, c.country_code, co.name AS country_name, c.admin_region, c.latitude, c.longitude,
  c.population, c.is_capital, c.description`;

const toCity = (row: CityRow): CityInfo => ({
  slug: row.slug,
  name: row.name,
  countryCode: row.country_code,
  countryName: row.country_name,
  adminRegion: row.admin_region,
  latitude: row.latitude,
  longitude: row.longitude,
  population: row.population,
  isCapital: row.is_capital,
  description: row.description,
});

/** The cities of the given slugs, in that order. 404 DESTINATION_NOT_FOUND for an unknown slug. */
export async function loadCities(slugs: string[]): Promise<CityInfo[]> {
  const rows = await prisma.$queryRaw<CityRow[]>`
    SELECT ${CITY_COLUMNS} FROM cities c JOIN countries co ON co.code = c.country_code
    WHERE c.slug IN (${Prisma.join(slugs)})`;
  const bySlug = new Map(rows.map((row) => [row.slug, toCity(row)]));
  return slugs.map((slug) => {
    const city = bySlug.get(slug);
    if (city === undefined) throw new AppError('Destination not found', 404, 'DESTINATION_NOT_FOUND');
    return city;
  });
}

/** A country and its largest / featured destinations. 404 COUNTRY_NOT_FOUND for an unknown code. */
export async function loadCountry(code: string): Promise<{ code: string; name: string; cities: CityInfo[] }> {
  const countries = await prisma.$queryRaw<{ code: string; name: string }[]>`
    SELECT code, name FROM countries WHERE code = ${code}`;
  const country = countries[0];
  if (country === undefined) throw new AppError('Country not found', 404, 'COUNTRY_NOT_FOUND');
  const rows = await prisma.$queryRaw<CityRow[]>`
    SELECT ${CITY_COLUMNS} FROM cities c JOIN countries co ON co.code = c.country_code
    WHERE c.country_code = ${code}
    ORDER BY c.is_featured DESC, c.population DESC NULLS LAST, c.is_capital DESC, c.slug
    LIMIT ${COUNTRY_CITY_LIMIT}::int`;
  return { code: country.code, name: country.name, cities: rows.map(toCity) };
}

/** True when the place search failed for a reason that only removes places, not the request. */
function placesUnavailable(error: unknown): boolean {
  return (
    error instanceof ExternalServiceError ||
    (error instanceof AppError && error.code === 'SERVICE_NOT_CONFIGURED')
  );
}

async function placesOf(city: CityInfo): Promise<{ places: Candidate[]; available: boolean }> {
  const search = (categories: SupportedPlaceCategory[], radius: number, limit: number) =>
    getDestinationPlaces(city.slug, { categories, radius, limit });
  // Each sight category is searched on its own: one slow category (Geoapify's historic search
  // times out around some cities, e.g. Ibadan) then costs only its own places, not every place.
  const results = await Promise.allSettled([
    ...SIGHT_CATEGORIES.map((category) =>
      search([category], SIGHTS_RADIUS_M, Math.ceil(SIGHTS_LIMIT / SIGHT_CATEGORIES.length)),
    ),
    search(['restaurant', 'cafe'], FOOD_PLACES_RADIUS_M, FOOD_PLACES_LIMIT),
  ]);
  const failed = results.flatMap((result) => (result.status === 'rejected' ? [result.reason] : []));
  const unexpected = failed.find((error) => !placesUnavailable(error));
  if (unexpected !== undefined) throw unexpected;
  if (failed.length === results.length) return { places: [], available: false };

  const lists = results.map((result) => (result.status === 'fulfilled' ? (result.value?.places ?? []) : []));
  const seen = new Set<string>();
  const places: Candidate[] = [];
  for (const place of lists.flat()) {
    if (seen.has(place.id)) continue;
    seen.add(place.id);
    places.push({
      ref: '',
      citySlug: city.slug,
      name: place.name,
      category: place.category,
      description: place.description,
      address: place.address,
      latitude: place.latitude,
      longitude: place.longitude,
      attribution: place.source.attribution,
    });
  }
  return { places, available: true };
}

async function foodsOf(city: CityInfo): Promise<Candidate[]> {
  const foods = (await listDestinationFoods(city.slug)) ?? [];
  return [...foods]
    .sort((a, b) => (a.featuredRank ?? 99) - (b.featuredRank ?? 99))
    .slice(0, FOODS_PER_CITY)
    .map((food) => ({
      ref: '',
      citySlug: city.slug,
      name: food.name,
      category: 'local-food' as const,
      description: food.description,
      address: null,
      latitude: null,
      longitude: null,
      attribution: 'Triply local food catalog',
    }));
}

/** Real places and dishes for each city, with references P1…, F1… in a stable order. */
export async function loadCandidates(cities: CityInfo[]): Promise<CandidateSet> {
  const perCity = await Promise.all(
    cities.map(async (city) => {
      const [places, foods] = await Promise.all([placesOf(city), foodsOf(city)]);
      return { city, places, foods };
    }),
  );
  const list: Candidate[] = [];
  const placesUnavailableFor: string[] = [];
  let p = 0;
  let f = 0;
  for (const { city, places, foods } of perCity) {
    if (!places.available) placesUnavailableFor.push(city.slug);
    for (const place of places.places) list.push({ ...place, ref: `P${++p}` });
    for (const food of foods) list.push({ ...food, ref: `F${++f}` });
  }
  return { list, byRef: new Map(list.map((candidate) => [candidate.ref, candidate])), placesUnavailable: placesUnavailableFor };
}

const short = (text: string | null, max: number) =>
  text === null ? '' : text.length > max ? `${text.slice(0, max - 1)}…` : text;

/** One line per candidate, grouped by city, for the model's context. */
export function describeCandidates(cities: CityInfo[], set: CandidateSet): string {
  return cities
    .map((city) => {
      const lines = set.list
        .filter((candidate) => candidate.citySlug === city.slug)
        .map((c) =>
          [
            c.ref,
            c.category,
            c.name,
            c.latitude === null ? 'no location' : `${c.latitude.toFixed(4)},${c.longitude!.toFixed(4)}`,
            short(c.address, 80),
            short(c.description, 160),
          ]
            .filter((part) => part !== '')
            .join(' | '),
        );
      const header = `## ${city.name} (${city.slug}), ${city.countryName}`;
      const note = set.placesUnavailable.includes(city.slug) ? '\n(place search unavailable here: dishes only)' : '';
      return `${header}${note}\n${lines.length > 0 ? lines.join('\n') : '(no candidates)'}`;
    })
    .join('\n\n');
}
