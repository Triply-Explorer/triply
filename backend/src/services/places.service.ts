import { env } from '../config/env.js';
import { prisma } from '../config/database.js';
import {
  GEOAPIFY_AREA_TIMEOUT_MS,
  GEOAPIFY_ATTRIBUTION,
  type GeoapifyBoundary,
  type GeoapifyPlace,
  type SupportedPlaceCategory,
  findBoundaries,
  searchPlaces,
} from '../integrations/geoapify/geoapify.client.js';
import { ExternalServiceError } from '../integrations/externalServiceError.js';
import type { Place, PlacesAreaStatus, PlacesMeta } from '../types/destinationExtras.js';
import { AppError } from '../utils/AppError.js';
import { TtlCache } from '../utils/ttlCache.js';

/** Geoapify allows storing Places results without limits; OSM data changes slowly. */
export const PLACES_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
export const PLACES_CACHE_MAX_ENTRIES = 500;
/** Administrative boundaries hardly ever change. */
export const BOUNDARY_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/** After a failed area search, the nearby list is served alone for a while before trying again. */
export const AREA_RETRY_AFTER_MS = 60 * 60 * 1000;
/** Places asked for in one area search (Geoapify bills per 20 places returned). */
export const AREA_SEARCH_LIMIT = 100;
/**
 * Area places further than this from the city are left out: Tokyo-to reaches the Izu and
 * Ogasawara islands (up to 1,000 km away), while Aydın's Aphrodisias lies 80 km out.
 */
export const AREA_MAX_DISTANCE_M = 150_000;
/** Extra nearby results asked for, so that a list still fills up after chain branches are merged. */
const NEARBY_SPARE = 8;
/** Only sights are worth a trip across the province; restaurants and cafés stay nearby. */
export const AREA_CATEGORIES: ReadonlySet<SupportedPlaceCategory> = new Set(['attraction', 'historic', 'museum', 'nature']);

/**
 * Turkish provincial centres whose name is not their province's (GeoNames PPLA in
 * prisma/seed-data/cities.json): their destination area is the province, not the district.
 */
export const PROVINCE_OF_CENTRE: Readonly<Record<string, string>> = { antakya: 'Hatay', adapazari: 'Sakarya', izmit: 'Kocaeli' };

const cache = new TtlCache<GeoapifyPlace[]>(PLACES_CACHE_TTL_MS, PLACES_CACHE_MAX_ENTRIES);
const boundaries = new TtlCache<{ boundary: GeoapifyBoundary | null }>(BOUNDARY_CACHE_TTL_MS, 2_000);
const areas = new TtlCache<{ places: GeoapifyPlace[]; name: string }>(PLACES_CACHE_TTL_MS, PLACES_CACHE_MAX_ENTRIES);
const areaFailures = new TtlCache<true>(AREA_RETRY_AFTER_MS, PLACES_CACHE_MAX_ENTRIES);
const areaJobs = new Map<string, Promise<void>>();

export function clearPlacesCache(): void {
  cache.clear();
  boundaries.clear();
  areas.clear();
  areaFailures.clear();
  areaJobs.clear();
}

/** Resolves once every area search started so far has finished (tests). */
export async function settleAreaSearches(): Promise<void> {
  await Promise.all([...areaJobs.values()]);
}

export interface PlacesQuery {
  categories: SupportedPlaceCategory[];
  radius: number;
  limit: number;
  /** Also search the whole city / province in the background (`expand=area`). */
  expand?: boolean;
}

const fold = (value: string) =>
  value
    .toLocaleLowerCase('tr')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/ı/g, 'i')
    .replace(/\s+province$/, '')
    .trim();

/**
 * The destination's area: the smallest administrative boundary (OSM admin_level 4 or finer)
 * whose name is the city's name (Aydın → Aydın province, Nazilli → Nazilli district, Paris →
 * the commune, Tokyo → Tokyo-to). Null when no boundary carries the city's name.
 */
export function chooseArea(found: GeoapifyBoundary[], names: string[]): GeoapifyBoundary | null {
  const wanted = new Set(names.filter((name) => name.trim() !== '').map(fold));
  const matching = found.filter((item) => item.adminLevel !== null && item.adminLevel >= 4 && item.names.some((name) => wanted.has(fold(name))));
  return matching.sort((a, b) => b.adminLevel! - a.adminLevel!)[0] ?? null;
}

/**
 * 2: has a Wikipedia article, 1: a Wikidata item, 0: neither (OSM tags), -1: neither and only a
 * memorial (plaques, busts and marker stones fill Tokyo's and Antalya's maps): listed last.
 */
const notability = (place: GeoapifyPlace) =>
  place.wikipedia !== null ? 2 : place.wikidata !== null ? 1 : place.memorial === true ? -1 : 0;

const NEAR_SAME_NAME_M = 300;
const rad = Math.PI / 180;
const roughMetres = (a: GeoapifyPlace, b: GeoapifyPlace) =>
  Math.hypot((a.latitude - b.latitude) * 111_320, (a.longitude - b.longitude) * 111_320 * Math.cos(a.latitude * rad));

/**
 * One entry per real place: features with the same Wikidata item or Wikipedia article are one
 * place (an ancient city and its theatre tagged with the city's article), and so are features
 * with the same name within 300 m (a restaurant mapped twice). Of a group the feature named like
 * the article is kept, otherwise the nearest.
 */
export function dedupePlaces(places: GeoapifyPlace[]): GeoapifyPlace[] {
  const byDistance = [...places].sort((a, b) => a.distance - b.distance);
  const kept: GeoapifyPlace[] = [];
  const index = new Map<string, number>();
  for (const place of byDistance) {
    const keys = [place.id, place.wikidata && `wd:${place.wikidata}`, place.wikipedia && `wp:${place.wikipedia}`].filter(
      (key): key is string => typeof key === 'string',
    );
    let at = keys.map((key) => index.get(key)).find((value) => value !== undefined);
    if (at === undefined) {
      const name = fold(place.name);
      const twin = kept.findIndex((other) => fold(other.name) === name && roughMetres(other, place) <= NEAR_SAME_NAME_M);
      if (twin !== -1) at = twin;
    }
    if (at === undefined) {
      kept.push(place);
      for (const key of keys) index.set(key, kept.length - 1);
      continue;
    }
    const current = kept[at]!;
    const article = (place.wikipedia ?? current.wikipedia)?.replace(/^[a-z-]+:/, '');
    if (article !== undefined && fold(place.name) === fold(article) && fold(current.name) !== fold(article)) kept[at] = place;
    for (const key of keys) index.set(key, at);
  }
  return kept;
}

/**
 * The name a list shows, without punctuation and branch numbers: "Tully's Coffee" and "Tullys
 * Coffee", "Can Pide 3" and "can pide4" read as the same entry; a longer number is part of the
 * name ("Kafe 1939").
 */
const listName = (name: string) => {
  const letters = fold(name).replace(/[^\p{L}\p{N}]+/gu, '');
  return letters.replace(/(?<=\p{L})\d{1,2}$/u, '') || letters;
};

/**
 * Nearest first, or (area search) places with an article first, then by distance. A name is
 * listed once: other branches of a chain, or a second "Clock Tower" further away, give way to
 * the next place.
 */
function rank(places: GeoapifyPlace[], limit: number, notableFirst: boolean): GeoapifyPlace[] {
  const unique = dedupePlaces(places);
  if (notableFirst) unique.sort((a, b) => notability(b) - notability(a) || a.distance - b.distance);
  else unique.sort((a, b) => a.distance - b.distance);
  const names = new Set<string>();
  return unique
    .filter((place) => {
      const name = listName(place.name);
      if (names.has(name)) return false;
      names.add(name);
      return true;
    })
    .slice(0, limit);
}

interface AreaCity {
  slug: string;
  name: string;
  localName: string | null;
  latitude: number;
  longitude: number;
}

/** Starts the area search once; its result (or failure) lands in the caches. */
function startAreaSearch(key: string, city: AreaCity, categories: SupportedPlaceCategory[], apiKey: string): void {
  if (areaJobs.has(key)) return;
  const job = (async () => {
    try {
      const { boundary } = await boundaries.getOrLoad(city.slug, async () => {
        const found = await findBoundaries(city.latitude, city.longitude, apiKey);
        // A centre named apart (Antakya) stands for its province (Hatay), not for its district.
        const province = PROVINCE_OF_CENTRE[city.slug];
        return { boundary: chooseArea(found, province === undefined ? [city.name, city.localName ?? ''] : [province]) };
      });
      if (boundary === null) {
        areaFailures.set(key, true);
        return;
      }
      const found = await searchPlaces(
        { latitude: city.latitude, longitude: city.longitude, categories, radius: 0, limit: AREA_SEARCH_LIMIT, areaPlaceId: boundary.placeId },
        apiKey,
        { timeoutMs: GEOAPIFY_AREA_TIMEOUT_MS },
      );
      areas.set(key, { places: found.filter((place) => place.distance <= AREA_MAX_DISTANCE_M), name: boundary.names[0] ?? city.name });
    } catch {
      areaFailures.set(key, true);
    } finally {
      areaJobs.delete(key);
    }
  })();
  areaJobs.set(key, job);
}

/**
 * Places around the destination's coordinates, nearest first, or null for an unknown slug.
 * No key → 503 SERVICE_NOT_CONFIGURED; provider failures → ExternalServiceError (502 UPSTREAM_ERROR).
 *
 * With `expand`, sights (museums, historic places, attractions) are also searched inside the
 * destination's administrative area, in the background: the nearby list is answered at once
 * with `meta.area = "pending"`, and once the area search is cached the answer merges both,
 * places with a Wikipedia article / Wikidata item first (`"complete"`). It is skipped when the
 * nearby list already holds enough such places, and `"unavailable"` when it failed or the
 * destination has no matching boundary (tried again after an hour).
 */
export async function getDestinationPlaces(slug: string, query: PlacesQuery): Promise<{ places: Place[]; meta: PlacesMeta } | null> {
  const city = await prisma.city.findUnique({ where: { slug }, select: { name: true, localName: true, latitude: true, longitude: true } });
  if (city === null) {
    return null;
  }
  const apiKey = env.GEOAPIFY_API_KEY;
  if (!apiKey) {
    throw new AppError('Places service is not configured', 503, 'SERVICE_NOT_CONFIGURED');
  }

  const { categories, radius, limit } = query;
  const point = { latitude: city.latitude, longitude: city.longitude };
  const key = `${city.latitude.toFixed(4)},${city.longitude.toFixed(4)}|${categories.join(',')}|${radius}|${limit}`;
  const sights = query.expand === true ? categories.filter((category) => AREA_CATEGORIES.has(category)) : [];
  let nearby: GeoapifyPlace[];
  try {
    nearby = await cache.getOrLoad(key, () => searchPlaces({ ...point, categories, radius, limit: Math.min(limit + NEARBY_SPARE, AREA_SEARCH_LIMIT) }, apiKey));
  } catch (error) {
    // Geoapify is sometimes slow around dense old towns (Gaziantep's historic keys: 1-20 s). With
    // an area search to fall back on, the answer goes on without the nearby list (not cached,
    // so the next request tries it again) instead of failing.
    if (sights.length === 0 || !(error instanceof ExternalServiceError)) throw error;
    nearby = [];
  }

  let found = rank(nearby, limit, false);
  let area: { status: PlacesAreaStatus; name: string | null } | undefined;
  if (query.expand === true) {
    const areaKey = `${slug}|${sights.join(',')}`;
    const cached = areas.get(areaKey);
    if (sights.length === 0) {
      area = { status: 'unavailable', name: null };
    } else if (cached !== undefined) {
      area = { status: 'complete', name: cached.name };
      const wanted = new Set(categories);
      found = rank([...nearby, ...cached.places.filter((place) => wanted.has(place.category))], limit, true);
    } else if (nearby.filter((place) => notability(place) > 0).length >= limit) {
      area = { status: 'complete', name: null };
      found = rank(nearby, limit, true);
    } else if (areaFailures.get(areaKey) !== undefined) {
      area = { status: 'unavailable', name: null };
      found = rank(nearby, limit, true);
    } else {
      startAreaSearch(areaKey, { slug, ...city }, sights, apiKey);
      area = { status: 'pending', name: null };
      found = rank(nearby, limit, true);
    }
  }

  const osm = GEOAPIFY_ATTRIBUTION[0]!.text;
  const places = found.map(
    ({ wikidata: _wikidata, wikipedia: _wikipedia, memorial: _memorial, ...place }): Place => ({ ...place, description: null, source: { provider: 'openstreetmap', attribution: osm } }),
  );

  return {
    places,
    meta: {
      categories,
      radius,
      limit,
      count: places.length,
      ...(area === undefined ? {} : { area: area.status, areaName: area.name }),
      attribution: GEOAPIFY_ATTRIBUTION.map((item) => ({ ...item })),
    },
  };
}
