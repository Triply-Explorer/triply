/**
 * English Wikipedia introductions through the MediaWiki Action API (stable), not the RESTBase
 * `rest_v1/page/summary` endpoint, which is part of the RESTBase deprecation.
 *
 * One request resolves several candidate titles at once (redirects followed). A page is accepted
 * only if it is a real article (not missing, not a disambiguation page, not a section redirect)
 * whose primary coordinates lie near the city's own coordinates, so "Paris" can never resolve to
 * the wrong Paris and a same-named city in another country is rejected.
 */
import { createConcurrencyLimit } from '../../utils/concurrencyLimit.js';
import { distanceKm } from '../../utils/geo.js';
import { normalizeSearchText } from '../../utils/searchNormalization.js';
import { ExternalServiceError } from '../externalServiceError.js';
import { getJson, type HttpJsonOptions } from '../httpJson.js';
import { type WikipediaPage, type WikipediaQuery, wikipediaQuerySchema } from './wikipedia.schemas.js';

const PROVIDER = 'wikipedia';
const API_URL = 'https://en.wikipedia.org/w/api.php';
/** Maximum distance between the article's coordinates and the city's (km). */
export const MAX_MATCH_DISTANCE_KM = 50;
const MIN_INTRO_LENGTH = 400;
const MAX_INTRO_LENGTH = 1_200;

/** Wikimedia asks clients to keep concurrent requests at 3 or fewer. */
const limit = createConcurrencyLimit(3);

export const WIKIPEDIA_LICENSE = {
  license: 'CC BY-SA 4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
} as const;

export interface CityLookup {
  name: string;
  localName: string | null;
  adminRegion: string | null;
  countryName: string;
  latitude: number;
  longitude: number;
  /** When known, the article's Wikidata item must match it exactly. */
  wikidataId: string | null;
}

export interface WikipediaIntroduction {
  title: string;
  text: string;
  url: string;
  wikidataId: string | null;
}

/**
 * Titles to try, most specific first where the plain name is risky. The plain name of a city
 * that shares its country's name (e.g. "Luxembourg") usually leads to the country article,
 * whose coordinates are often the capital's, so the city-specific titles come first there.
 */
export function candidateTitles(city: CityLookup): string[] {
  const cityTitles = [`${city.name} (city)`, `${city.name} City`];
  const sharesCountryName = normalizeSearchText(city.name) === normalizeSearchText(city.countryName);
  const titles = [
    ...(sharesCountryName ? cityTitles : [city.name]),
    ...(sharesCountryName ? [] : cityTitles),
    city.adminRegion && city.adminRegion !== city.name ? `${city.name}, ${city.adminRegion}` : null,
    `${city.name}, ${city.countryName}`,
    city.localName,
  ];
  // '|' separates titles in the API; such titles cannot exist anyway.
  return [...new Set(titles.filter((t): t is string => !!t && !t.includes('|')))];
}

export function buildQueryUrl(titles: string[]): URL {
  const url = new URL(API_URL);
  url.search = new URLSearchParams({
    action: 'query',
    format: 'json',
    formatversion: '2',
    redirects: '1',
    prop: 'extracts|coordinates|pageprops|info',
    exintro: '1',
    explaintext: '1',
    exlimit: 'max',
    colimit: 'max',
    ppprop: 'wikibase_item|disambiguation',
    inprop: 'url',
    titles: titles.join('|'),
  }).toString();
  return url;
}

/** Follows normalization and redirects; null for redirects to a section (not a whole article). */
function resolvePage(requested: string, query: NonNullable<WikipediaQuery['query']>): WikipediaPage | null {
  let title = query.normalized?.find((n) => n.from === requested)?.to ?? requested;
  const redirect = query.redirects?.find((r) => r.from === title);
  if (redirect) {
    if (redirect.tofragment) return null;
    title = redirect.to;
  }
  return query.pages?.find((p) => p.title === title) ?? null;
}

/** Lead paragraphs, at most ~1,200 characters, cut at a sentence end. */
export function trimIntroduction(extract: string): string {
  const paragraphs = extract
    .split(/\n+/)
    // Removed pronunciation audio leaves "( ; Turkish: …)" or "( )" behind in plain-text extracts.
    .map((p) =>
      p
        .replace(/\(\s*[;,]\s*/g, '(')
        .replace(/\(\s*\)/g, '')
        .replace(/\s{2,}/g, ' ')
        .replace(/\s+([,.;])/g, '$1')
        .trim(),
    )
    .filter((p) => p !== '');
  let text = '';
  for (const paragraph of paragraphs) {
    if (text.length >= MIN_INTRO_LENGTH) break;
    text = text ? `${text}\n\n${paragraph}` : paragraph;
  }
  if (text.length <= MAX_INTRO_LENGTH) return text;
  const cut = text.slice(0, MAX_INTRO_LENGTH);
  const end = cut.lastIndexOf('. ');
  return end > MIN_INTRO_LENGTH / 2 ? cut.slice(0, end + 1) : `${cut.trimEnd()}…`;
}

export function matchesCity(page: WikipediaPage, city: CityLookup): boolean {
  if (page.missing || page.invalid || page.ns !== 0 || page.pageprops?.disambiguation !== undefined) return false;
  if (!page.extract?.trim() || !page.fullurl) return false;
  if (city.wikidataId && page.pageprops?.wikibase_item !== city.wikidataId) return false;
  const point = page.coordinates?.find((c) => (c.globe ?? 'earth') === 'earth' && c.primary !== false);
  return point !== undefined && distanceKm(city, { latitude: point.lat, longitude: point.lon }) <= MAX_MATCH_DISTANCE_KM;
}

/**
 * The first candidate article that matches the city, or null when none does.
 * Throws ExternalServiceError when Wikipedia cannot be reached or answers unexpectedly.
 */
export async function findCityIntroduction(city: CityLookup, options: HttpJsonOptions = {}): Promise<WikipediaIntroduction | null> {
  const titles = candidateTitles(city);
  const body = await limit(() => getJson(PROVIDER, buildQueryUrl(titles), options));
  const parsed = wikipediaQuerySchema.safeParse(body);
  if (!parsed.success) {
    throw new ExternalServiceError(PROVIDER, 'BAD_RESPONSE');
  }
  const query = parsed.data.query;
  if (!query) return null;

  for (const requested of titles) {
    const page = resolvePage(requested, query);
    if (page && matchesCity(page, city)) {
      return {
        title: page.title,
        text: trimIntroduction(page.extract!),
        url: page.fullurl!,
        wikidataId: page.pageprops?.wikibase_item ?? null,
      };
    }
  }
  return null;
}
