/**
 * GET /places/search (api-contract §7.11): free-text place search for adding stops, through
 * Geoapify Geocoding Autocomplete. With `near` (a destination id) results around that city come
 * first. Results are cached for 24 h; no key → 503 SERVICE_NOT_CONFIGURED, provider failure →
 * 502 UPSTREAM_ERROR. The result carries name, address and coordinates, exactly the fields a
 * stop stores, so the client can send it to POST /trips/:tripId/stops as it is.
 */
import { env } from '../config/env.js';
import { prisma } from '../config/database.js';
import { GEOAPIFY_ATTRIBUTION, type GeoapifySearchResult, autocompletePlaces } from '../integrations/geoapify/geoapify.client.js';
import type { Attribution } from '../types/weather.js';
import { AppError } from '../utils/AppError.js';
import { TtlCache } from '../utils/ttlCache.js';

const cache = new TtlCache<GeoapifySearchResult[]>(24 * 60 * 60 * 1000, 1000);

export function clearPlaceSearchCache(): void {
  cache.clear();
}

export interface PlaceSearch {
  results: GeoapifySearchResult[];
  attribution: Attribution[];
}

export async function searchPlacesByText(text: string, limit: number, nearSlug: string | undefined): Promise<PlaceSearch> {
  let near: { latitude: number; longitude: number } | undefined;
  if (nearSlug !== undefined) {
    const city = await prisma.city.findUnique({ where: { slug: nearSlug }, select: { latitude: true, longitude: true } });
    if (city === null) throw new AppError('Destination not found', 404, 'DESTINATION_NOT_FOUND');
    near = city;
  }
  const apiKey = env.GEOAPIFY_API_KEY;
  if (!apiKey) throw new AppError('Place search is not configured', 503, 'SERVICE_NOT_CONFIGURED');

  const key = `${text.toLowerCase()}|${limit}|${near ? `${near.latitude.toFixed(3)},${near.longitude.toFixed(3)}` : ''}`;
  const results = await cache.getOrLoad(key, () => autocompletePlaces({ text, limit, near }, apiKey));
  return { results, attribution: GEOAPIFY_ATTRIBUTION.map((item) => ({ ...item })) };
}
