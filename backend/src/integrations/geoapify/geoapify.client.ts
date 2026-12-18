import { z } from 'zod';
import type { Attribution } from '../../types/weather.js';
import { ExternalServiceError } from '../externalServiceError.js';
import { type HttpJsonOptions, getJson } from '../httpJson.js';

const PROVIDER = 'Geoapify';
const PLACES_URL = 'https://api.geoapify.com/v2/places';
/**
 * Dense cities are slow: tourism.sights around central Paris took 3.3-5.8 s in live tests.
 * Results are cached for 24 h, so one slower first call is acceptable.
 */
export const GEOAPIFY_TIMEOUT_MS = 8_000;

/** Public category → Geoapify category keys (https://apidocs.geoapify.com/docs/places/#categories). */
export const PLACE_CATEGORY_KEYS = {
  attraction: ['tourism.attraction', 'tourism.sights'],
  museum: ['entertainment.museum'],
  restaurant: ['catering.restaurant'],
  cafe: ['catering.cafe'],
} as const;
export type SupportedPlaceCategory = keyof typeof PLACE_CATEGORY_KEYS;
export const SUPPORTED_PLACE_CATEGORIES = Object.keys(PLACE_CATEGORY_KEYS) as SupportedPlaceCategory[];

/** Most specific first: a museum is usually also tagged tourism.attraction. */
const CLASSIFY_ORDER: SupportedPlaceCategory[] = ['museum', 'cafe', 'restaurant', 'attraction'];

const featureSchema = z.object({
  type: z.literal('Feature'),
  properties: z.object({
    place_id: z.string().min(1),
    name: z.string().optional(),
    /** OSM name:<lang> tags; `en` is preferred when present. */
    name_international: z.record(z.string(), z.string()).optional(),
    categories: z.array(z.string()),
    lat: z.number().min(-90).max(90),
    lon: z.number().min(-180).max(180),
    formatted: z.string().optional(),
    address_line2: z.string().optional(),
    distance: z.number().nonnegative().optional(),
  }),
});

export const geoapifyPlacesSchema = z.object({ type: z.literal('FeatureCollection'), features: z.array(featureSchema) });

export interface GeoapifyPlace {
  id: string;
  /** English name (OSM name:en) when available, otherwise the local name. */
  name: string;
  /** Local name when it differs from `name`, otherwise null. */
  localName: string | null;
  category: SupportedPlaceCategory;
  address: string | null;
  latitude: number;
  longitude: number;
  /** Metres from the city centre. */
  distance: number;
}

export interface PlacesRequest {
  latitude: number;
  longitude: number;
  categories: SupportedPlaceCategory[];
  radius: number;
  limit: number;
}

export const GEOAPIFY_ATTRIBUTION: Attribution[] = [
  {
    provider: 'OpenStreetMap',
    text: '© OpenStreetMap contributors',
    url: 'https://www.openstreetmap.org/copyright',
    license: 'ODbL 1.0',
    licenseUrl: 'https://opendatacommons.org/licenses/odbl/1-0/',
  },
  { provider: 'Geoapify', text: 'Powered by Geoapify', url: 'https://www.geoapify.com/', license: null, licenseUrl: null },
];

export function buildPlacesUrl(request: PlacesRequest, apiKey: string): URL {
  const keys = request.categories.flatMap((category) => PLACE_CATEGORY_KEYS[category]);
  const url = new URL(PLACES_URL);
  url.search = new URLSearchParams({
    categories: keys.join(','),
    filter: `circle:${request.longitude},${request.latitude},${request.radius}`,
    bias: `proximity:${request.longitude},${request.latitude}`,
    // Unnamed places are useless to show; filtering upstream keeps `limit` results usable.
    conditions: 'named',
    limit: String(request.limit),
    lang: 'en',
    apiKey,
  }).toString();
  return url;
}

function classify(categories: string[], requested: SupportedPlaceCategory[]): SupportedPlaceCategory | null {
  return (
    CLASSIFY_ORDER.find(
      (category) => requested.includes(category) && PLACE_CATEGORY_KEYS[category].some((key) => categories.some((c) => c === key || c.startsWith(`${key}.`))),
    ) ?? null
  );
}

/** Named places around a point, nearest first. Unnamed or unclassifiable features are dropped. */
export async function searchPlaces(request: PlacesRequest, apiKey: string, options: HttpJsonOptions = {}): Promise<GeoapifyPlace[]> {
  const body = await getJson(PROVIDER, buildPlacesUrl(request, apiKey), { timeoutMs: GEOAPIFY_TIMEOUT_MS, ...options });
  const parsed = geoapifyPlacesSchema.safeParse(body);
  if (!parsed.success) {
    throw new ExternalServiceError(PROVIDER, 'BAD_RESPONSE');
  }

  const places: GeoapifyPlace[] = [];
  for (const { properties: p } of parsed.data.features) {
    const local = p.name?.trim() || null;
    const name = p.name_international?.en?.trim() || local;
    const category = classify(p.categories, request.categories);
    if (!name || category === null) continue;
    places.push({
      id: p.place_id,
      name,
      localName: local !== null && local !== name ? local : null,
      category,
      address: p.formatted?.trim() || p.address_line2?.trim() || null,
      latitude: p.lat,
      longitude: p.lon,
      distance: Math.round(p.distance ?? 0),
    });
  }
  return places.sort((a, b) => a.distance - b.distance).slice(0, request.limit);
}

// ---- Place search (Geocoding Autocomplete) ---------------------------------------------------

const AUTOCOMPLETE_URL = 'https://api.geoapify.com/v1/geocode/autocomplete';

const autocompleteSchema = z.object({
  results: z.array(
    z.object({
      place_id: z.string().min(1),
      name: z.string().optional(),
      formatted: z.string().optional(),
      address_line1: z.string().optional(),
      address_line2: z.string().optional(),
      lat: z.number().min(-90).max(90),
      lon: z.number().min(-180).max(180),
      result_type: z.string().optional(),
      country_code: z.string().optional(),
    }),
  ),
});

export interface GeoapifySearchResult {
  id: string;
  name: string;
  address: string | null;
  latitude: number;
  longitude: number;
  /** Geoapify result type: amenity, street, city, … */
  type: string | null;
  countryCode: string | null;
}

export interface PlaceSearchRequest {
  text: string;
  limit: number;
  /** Results near this point come first. */
  near?: { latitude: number; longitude: number } | undefined;
}

export function buildAutocompleteUrl(request: PlaceSearchRequest, apiKey: string): URL {
  const params = new URLSearchParams({ text: request.text, format: 'json', limit: String(request.limit), lang: 'en', apiKey });
  if (request.near !== undefined) params.set('bias', `proximity:${request.near.longitude},${request.near.latitude}`);
  const url = new URL(AUTOCOMPLETE_URL);
  url.search = params.toString();
  return url;
}

/** Places, addresses and cities matching a free text, best first. */
export async function autocompletePlaces(request: PlaceSearchRequest, apiKey: string, options: HttpJsonOptions = {}): Promise<GeoapifySearchResult[]> {
  const body = await getJson(PROVIDER, buildAutocompleteUrl(request, apiKey), { timeoutMs: GEOAPIFY_TIMEOUT_MS, ...options });
  const parsed = autocompleteSchema.safeParse(body);
  if (!parsed.success) throw new ExternalServiceError(PROVIDER, 'BAD_RESPONSE');
  return parsed.data.results.flatMap((r): GeoapifySearchResult[] => {
    const name = r.name?.trim() || r.address_line1?.trim();
    if (!name) return [];
    const address = r.formatted?.trim() || r.address_line2?.trim() || null;
    return [
      {
        id: r.place_id,
        name,
        address: address === name ? (r.address_line2?.trim() ?? null) : address,
        latitude: r.lat,
        longitude: r.lon,
        type: r.result_type ?? null,
        countryCode: r.country_code ? r.country_code.toUpperCase() : null,
      },
    ];
  });
}
