import { env } from '../config/env.js';
import { prisma } from '../config/database.js';
import { GEOAPIFY_ATTRIBUTION, type GeoapifyPlace, type SupportedPlaceCategory, searchPlaces } from '../integrations/geoapify/geoapify.client.js';
import type { Place, PlacesMeta } from '../types/destinationExtras.js';
import { AppError } from '../utils/AppError.js';
import { TtlCache } from '../utils/ttlCache.js';

/** Geoapify allows storing Places results without limits; OSM data changes slowly. */
export const PLACES_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
export const PLACES_CACHE_MAX_ENTRIES = 500;

const cache = new TtlCache<GeoapifyPlace[]>(PLACES_CACHE_TTL_MS, PLACES_CACHE_MAX_ENTRIES);

export function clearPlacesCache(): void {
  cache.clear();
}

export interface PlacesQuery {
  categories: SupportedPlaceCategory[];
  radius: number;
  limit: number;
}

/**
 * Places around the destination's coordinates, nearest first, or null for an unknown slug.
 * No key → 503 SERVICE_NOT_CONFIGURED; provider failures → ExternalServiceError (502 UPSTREAM_ERROR).
 */
export async function getDestinationPlaces(slug: string, query: PlacesQuery): Promise<{ places: Place[]; meta: PlacesMeta } | null> {
  const city = await prisma.city.findUnique({ where: { slug }, select: { latitude: true, longitude: true } });
  if (city === null) {
    return null;
  }
  const apiKey = env.GEOAPIFY_API_KEY;
  if (!apiKey) {
    throw new AppError('Places service is not configured', 503, 'SERVICE_NOT_CONFIGURED');
  }

  const key = `${city.latitude.toFixed(4)},${city.longitude.toFixed(4)}|${query.categories.join(',')}|${query.radius}|${query.limit}`;
  const found = await cache.getOrLoad(key, () => searchPlaces({ ...city, ...query }, apiKey));
  const osm = GEOAPIFY_ATTRIBUTION[0]!.text;
  const places = found.map((place): Place => ({ ...place, description: null, source: { provider: 'openstreetmap', attribution: osm } }));

  return {
    places,
    meta: { ...query, count: places.length, attribution: GEOAPIFY_ATTRIBUTION.map((item) => ({ ...item })) },
  };
}
