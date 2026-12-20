import { z } from 'zod';
import type { Attribution } from '../../types/weather.js';
import { ExternalServiceError } from '../externalServiceError.js';
import { type HttpJsonOptions, getJson } from '../httpJson.js';

const PROVIDER = 'Geoapify';
const PLACES_URL = 'https://api.geoapify.com/v2/places';
const BOUNDARIES_URL = 'https://api.geoapify.com/v1/boundaries/part-of';
/**
 * Dense cities are slow: tourism.sights around central Paris took 3.3-5.8 s in live tests.
 * Results are cached for 24 h, so one slower first call is acceptable.
 */
export const GEOAPIFY_TIMEOUT_MS = 8_000;
/**
 * A search inside a whole city or province runs in the background (the user already has the
 * nearby results), so it may take longer: Paris with every historic key took ~20 s in tests.
 */
export const GEOAPIFY_AREA_TIMEOUT_MS = 30_000;

/** Public category → Geoapify category keys (https://apidocs.geoapify.com/docs/places/#categories). */
export const PLACE_CATEGORY_KEYS = {
  attraction: ['tourism.attraction', 'tourism.sights'],
  museum: ['entertainment.museum'],
  restaurant: ['catering.restaurant'],
  cafe: ['catering.cafe'],
  /** Historic places; every key is listed in the Places API "Supported categories" table. */
  historic: [
    'heritage',
    'building.historic',
    'tourism.sights.archaeological_site',
    'tourism.sights.castle',
    'tourism.sights.city_gate',
    'tourism.sights.fort',
    'tourism.sights.memorial',
    'tourism.sights.monastery',
    'tourism.sights.place_of_worship',
    'tourism.sights.ruines',
    'tourism.sights.tower',
  ],
  /** Nature: peaks, lakes, beaches, national parks, protected areas. Only returned when named. */
  nature: ['natural', 'national_park', 'beach'],
} as const;
export type SupportedPlaceCategory = keyof typeof PLACE_CATEGORY_KEYS;
export const SUPPORTED_PLACE_CATEGORIES = Object.keys(PLACE_CATEGORY_KEYS) as SupportedPlaceCategory[];
/**
 * Sent when the client names no category: the original four. `historic` overlaps with
 * `attraction` (tourism.sights); it and `nature` are only returned when asked for by name.
 */
export const DEFAULT_PLACE_CATEGORIES: SupportedPlaceCategory[] = ['attraction', 'cafe', 'museum', 'restaurant'];

/** Most specific first: a museum is usually also tagged tourism.attraction (and often heritage). */
const CLASSIFY_ORDER: SupportedPlaceCategory[] = ['museum', 'historic', 'nature', 'cafe', 'restaurant', 'attraction'];

/** OSM names are text, but Geoapify sends a name made only of digits as a JSON number ("320"). */
const nameSchema = z.union([z.string(), z.number().transform(String)]);

const featureSchema = z.object({
  type: z.literal('Feature'),
  properties: z.object({
    place_id: z.string().min(1),
    name: nameSchema.optional(),
    /** OSM name:<lang> tags; `en` is preferred when present. */
    name_international: z.record(z.string(), nameSchema).optional(),
    categories: z.array(z.string()),
    lat: z.number().min(-90).max(90),
    lon: z.number().min(-180).max(180),
    formatted: z.string().optional(),
    address_line2: z.string().optional(),
    distance: z.number().nonnegative().optional(),
    /** The OSM tags of the place (wikidata, wikipedia, cuisine, disused:*, …). */
    datasource: z.object({ raw: z.record(z.string(), z.unknown()).optional() }).optional(),
  }),
});

export const geoapifyPlacesSchema = z.object({ type: z.literal('FeatureCollection'), features: z.array(featureSchema) });
/** The envelope only: features are checked one by one, so one odd feature cannot hide the rest. */
const collectionSchema = z.object({ type: z.literal('FeatureCollection'), features: z.array(z.unknown()) });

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
  /** OSM `wikidata` tag ("Q462630"), or null. */
  wikidata: string | null;
  /** OSM `wikipedia` tag ("en:Nysa (Caria)"), or null. */
  wikipedia: string | null;
  /** Tagged `historic=memorial` or `monument`: a plaque, bust, statue or marker stone. */
  memorial?: boolean;
}

export interface PlacesRequest {
  latitude: number;
  longitude: number;
  categories: SupportedPlaceCategory[];
  radius: number;
  limit: number;
  /**
   * Search inside this Geoapify boundary (a city or province) instead of the circle around the
   * centre. No proximity bias then: with one, Geoapify stops short of a province's far side.
   */
  areaPlaceId?: string;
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
  const where: Record<string, string> =
    request.areaPlaceId === undefined
      ? {
          filter: `circle:${request.longitude},${request.latitude},${request.radius}`,
          bias: `proximity:${request.longitude},${request.latitude}`,
        }
      : { filter: `place:${request.areaPlaceId}` };
  url.search = new URLSearchParams({
    categories: keys.join(','),
    ...where,
    // Unnamed places are useless to show; filtering upstream keeps `limit` results usable.
    conditions: 'named',
    limit: String(request.limit),
    lang: 'en',
    apiKey,
  }).toString();
  return url;
}

/** Great-circle distance in metres (Geoapify only reports one when a proximity bias is set). */
export function distanceMetres(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const rad = Math.PI / 180;
  const a =
    Math.sin(((lat2 - lat1) * rad) / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lon2 - lon1) * rad) / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(a)));
}

const tag = (raw: Record<string, unknown>, key: string): string | null => {
  const value = raw[key];
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
};

/**
 * OSM marks a closed business with a lifecycle prefix (disused:amenity=cafe, was:…), an
 * end_date in the past or opening_hours "closed"/"off". Such places are not shown.
 */
export function isClosed(raw: Record<string, unknown>, today = new Date()): boolean {
  if (Object.keys(raw).some((key) => /^(disused|abandoned|was|demolished|razed|removed):/.test(key))) return true;
  const hours = tag(raw, 'opening_hours');
  if (hours !== null && /^(closed|off)$/i.test(hours)) return true;
  const end = tag(raw, 'end_date');
  if (end !== null && /^\d{4}(-\d{2}(-\d{2})?)?$/.test(end) && end <= today.toISOString().slice(0, end.length)) return true;
  return false;
}

/**
 * A "café" whose OSM cuisine is a meal (kebab, burger, pizza, …) is a restaurant or a snack bar
 * tagged amenity=cafe by mistake: it is not listed among the cafés.
 */
const MEAL_CUISINE = /(^|;)\s*(kebab|doner|döner|burger|pizza|chicken|fried_chicken|sandwich|pide|lahmacun|fish|seafood|steak_house|meat|grill|barbecue|sushi|ramen|noodle|fast_food)\s*(;|$)/i;
export function isMealPlaceTaggedAsCafe(raw: Record<string, unknown>): boolean {
  const cuisine = tag(raw, 'cuisine');
  return cuisine !== null && MEAL_CUISINE.test(cuisine) && !/(^|;)\s*(coffee_shop|coffee|tea|cake|dessert|ice_cream)\s*(;|$)/i.test(cuisine);
}

export interface GeoapifyBoundary {
  placeId: string;
  /** OSM admin_level (2 country, 4 province / state, 6 district, 8 municipality…), or null. */
  adminLevel: number | null;
  /** Local name, then name:en and int_name when present, for matching. */
  names: string[];
}

const boundarySchema = z.object({
  properties: z.object({
    place_id: z.string().min(1),
    name: nameSchema.optional(),
    datasource: z.object({ raw: z.record(z.string(), z.unknown()).optional() }).optional(),
  }),
});

/** The administrative boundaries that contain a point (Geoapify Boundaries API "part-of"). */
export async function findBoundaries(latitude: number, longitude: number, apiKey: string, options: HttpJsonOptions = {}): Promise<GeoapifyBoundary[]> {
  const url = new URL(BOUNDARIES_URL);
  url.search = new URLSearchParams({ lat: String(latitude), lon: String(longitude), geometry: 'point', apiKey }).toString();
  const body = await getPlacesJson(url, options);
  const collection = collectionSchema.safeParse(body);
  if (!collection.success) throw new ExternalServiceError(PROVIDER, 'BAD_RESPONSE');
  return collection.data.features.flatMap((item): GeoapifyBoundary[] => {
    const feature = boundarySchema.safeParse(item);
    if (!feature.success) return [];
    const { place_id, name, datasource } = feature.data.properties;
    const raw = datasource?.raw ?? {};
    const level = Number(raw.admin_level);
    const names = [name, tag(raw, 'name:en'), tag(raw, 'int_name')].filter((value): value is string => typeof value === 'string' && value !== '');
    return [{ placeId: place_id, adminLevel: Number.isInteger(level) ? level : null, names: [...new Set(names)] }];
  });
}

function classify(categories: string[], requested: SupportedPlaceCategory[]): SupportedPlaceCategory | null {
  return (
    CLASSIFY_ORDER.find(
      (category) => requested.includes(category) && PLACE_CATEGORY_KEYS[category].some((key) => categories.some((c) => c === key || c.startsWith(`${key}.`))),
    ) ?? null
  );
}

/** Pause before the one retry of a transient failure. */
export const GEOAPIFY_RETRY_DELAY_MS = 400;

/**
 * Worth one more try: the network failed or Geoapify answered 5xx. Not a timeout (the wait would
 * double), not 429 (asking again costs quota) and not a 4xx or a bad body (it would fail the same way).
 */
function isTransient(error: unknown): boolean {
  return error instanceof ExternalServiceError && error.kind === 'UNAVAILABLE' && (error.status === undefined || error.status >= 500);
}

async function getPlacesJson(url: URL, options: HttpJsonOptions): Promise<unknown> {
  const get = () => getJson(PROVIDER, url, { timeoutMs: GEOAPIFY_TIMEOUT_MS, ...options });
  try {
    return await get();
  } catch (error) {
    if (!isTransient(error)) throw error;
    await new Promise((resolve) => setTimeout(resolve, GEOAPIFY_RETRY_DELAY_MS));
    return get();
  }
}

/**
 * Named places around a point, nearest first. Unnamed or unclassifiable features are dropped, and
 * so is a feature that does not match the schema; only a response with nothing usable is an error.
 */
export async function searchPlaces(request: PlacesRequest, apiKey: string, options: HttpJsonOptions = {}): Promise<GeoapifyPlace[]> {
  const body = await getPlacesJson(buildPlacesUrl(request, apiKey), options);
  const collection = collectionSchema.safeParse(body);
  if (!collection.success) {
    throw new ExternalServiceError(PROVIDER, 'BAD_RESPONSE');
  }
  const features = collection.data.features.flatMap((item) => {
    const feature = featureSchema.safeParse(item);
    return feature.success ? [feature.data] : [];
  });
  if (features.length === 0 && collection.data.features.length > 0) {
    throw new ExternalServiceError(PROVIDER, 'BAD_RESPONSE');
  }

  const places: GeoapifyPlace[] = [];
  for (const { properties: p } of features) {
    const local = p.name?.trim() || null;
    const name = p.name_international?.en?.trim() || local;
    const category = classify(p.categories, request.categories);
    if (!name || category === null) continue;
    const raw = p.datasource?.raw ?? {};
    if (isClosed(raw)) continue;
    if (category === 'cafe' && isMealPlaceTaggedAsCafe(raw)) continue;
    places.push({
      id: p.place_id,
      name,
      localName: local !== null && local !== name ? local : null,
      category,
      address: p.formatted?.trim() || p.address_line2?.trim() || null,
      latitude: p.lat,
      longitude: p.lon,
      distance: Math.round(p.distance ?? distanceMetres(request.latitude, request.longitude, p.lat, p.lon)),
      wikidata: tag(raw, 'wikidata'),
      wikipedia: tag(raw, 'wikipedia'),
      memorial: raw.historic === 'memorial' || raw.historic === 'monument',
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
